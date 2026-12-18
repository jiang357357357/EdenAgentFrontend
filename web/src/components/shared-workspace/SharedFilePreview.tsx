import { Code2, Eye, FolderOpen, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createSharedWorkspaceClient, type SharedFileTarget, type SharedFileView } from '../../lib/shared-workspace-client'
import { showDesktopWorkspaceItem } from '../../lib/desktop-window'
import { WorkspaceFilePreview, filePreviewKind } from '../workbench/WorkspaceFilePreview'
import { workspaceEditorLanguage } from '../workbench/workspace-editor-language'

export default function SharedFilePreview({ target }: { target: SharedFileTarget }) {
  const { sessionId, directoryPath, relativePath } = target
  const client = useMemo(() => createSharedWorkspaceClient(directoryPath, sessionId), [directoryPath, sessionId])
  const [file, setFile] = useState<SharedFileView>()
  const [error, setError] = useState('')
  const [source, setSource] = useState(false)
  const [retry, setRetry] = useState(0)
  const [imageFailed, setImageFailed] = useState(false)
  useEffect(() => {
    let active = true
    const invalidate = () => {
      active = false
      setFile(undefined)
      setError('共享目录或账号已切换，请从资料库重新打开')
    }
    const identityChanged = () => { if (!client.isCurrent()) invalidate() }
    setError(''); setFile(undefined); setImageFailed(false)
    void client.fileView(target, true).then(data => {
      if (active && client.isCurrent()) setFile(data)
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '共享文件读取失败') })
    window.addEventListener('edenagent:shared-directory-changed', invalidate)
    window.addEventListener('edenagent:account-changed', identityChanged)
    window.addEventListener('edenagent:runtime-origin-changed', identityChanged)
    window.addEventListener('storage', identityChanged)
    return () => {
      active = false
      window.removeEventListener('edenagent:shared-directory-changed', invalidate)
      window.removeEventListener('edenagent:account-changed', identityChanged)
      window.removeEventListener('edenagent:runtime-origin-changed', identityChanged)
      window.removeEventListener('storage', identityChanged)
    }
  }, [target, client, retry])

  const show = async (button: HTMLButtonElement) => {
    try {
      const item = await client.fileView(target, false)
      if (button.isConnected && client.isCurrent()) await showDesktopWorkspaceItem(item.root, item.path, 'file')
    } catch (reason) { if (button.isConnected) setError(reason instanceof Error ? reason.message : '文件定位失败') }
  }
  const preview = file?.kind === 'text' && !file.truncated && filePreviewKind(relativePath, workspaceEditorLanguage(relativePath)[0])
  return <section className="workbench-file workbench-text-file" aria-label={'共享文件预览 ' + relativePath}>
    <header>
      <span className="shrink-0 text-xs text-text-muted">共享 · 只读</span>
      <span className="min-w-0 flex-1 truncate" title={file?.path ?? relativePath}>{relativePath}</span>
      <div className="workbench-file-actions">
        {preview && <button type="button" title={source ? '查看预览' : '查看源码'} aria-label={source ? '查看预览' : '查看源码'}
          onClick={() => setSource(value => !value)}>{source ? <Eye size={16} /> : <Code2 size={16} />}</button>}
        {file && window.edenAgentDesktop && <button type="button" title="在资源管理器中显示" aria-label="在资源管理器中显示"
          onClick={event => void show(event.currentTarget)}><FolderOpen size={16} /></button>}
        <button type="button" title="重新读取" aria-label="重新读取" onClick={() => setRetry(value => value + 1)}><RefreshCw size={16} /></button>
      </div>
    </header>
    {error && <p role="alert" className="p-4 text-sm text-danger">{error}</p>}
    {!file ? !error && <p role="status" className="p-4 text-sm text-text-muted">正在读取共享文件…</p>
      : file.kind === 'binary' || imageFailed ? <div className="workbench-large-file-prompt surface-scrollbars overflow-auto">
        <h2>{imageFailed ? '图片加载失败' : file.truncated ? '图片超过 4 MiB' : '暂不支持预览此格式'}</h2>
        <p>{file.size.toLocaleString()} 字节</p>
        {window.edenAgentDesktop && <button type="button" onClick={event => void show(event.currentTarget)}>在资源管理器中显示</button>}
      </div> : file.kind === 'image' ? <div className="workbench-file-preview">
        <img src={file.content} alt={relativePath} onError={() => setImageFailed(true)} /></div>
        : preview && !source ? <WorkspaceFilePreview kind={preview} draft={file.content} />
          : <>{file.truncated && <p className="px-4 py-2 text-xs text-warning">仅显示前 1 MiB</p>}
            <pre className="surface-scrollbars min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-5 font-mono text-sm">{file.content}</pre></>}
  </section>
}
