import { useEffect, useState } from 'react'
import { readWorkspaceFilePage, type WorkspaceFileContent } from '../../lib/agent-client'
import { useDocumentRegistration } from './document-lifecycle'
import { useWorkspaceFileActions } from './use-workspace-file-actions'
import { WorkspaceMonacoView } from './WorkspaceMonacoView'
import { workspaceEditorLanguage } from './workspace-editor-language'

type PageRequest = { offsets: number[]; revision?: string }
type FilePage = Awaited<ReturnType<typeof readWorkspaceFilePage>>

export default function WorkspaceLargeFileView({ sessionId, file, reload }: {
  sessionId: string
  file: WorkspaceFileContent
  reload(): void
}) {
  const [request, setRequest] = useState<PageRequest>({ offsets: [0] })
  const [loaded, setLoaded] = useState<{ request: PageRequest; page?: FilePage; error?: string }>()
  const [language, languageName] = workspaceEditorLanguage(file.name)

  const { editor, commands, shortcuts, wrap } = useWorkspaceFileActions({ content: '', language, readOnly: true })
  useDocumentRegistration({ dirty: false, commands })

  useEffect(() => {
    let active = true
    void readWorkspaceFilePage(sessionId, file.path, request.offsets.at(-1)!, request.revision)
      .then(page => {
        if (!active) return
        setLoaded(page.binary ? { request, error: '当前文件无法作为 UTF-8 文本打开。' } : { request, page })
      })
      .catch(error => { if (active) setLoaded({ request, error: error instanceof Error ? error.message : String(error) }) })
    return () => { active = false }
  }, [sessionId, file.path, request])

  const pending = loaded?.request !== request
  const page = loaded?.page
  function openOffsets(offsets: number[]) {
    if (page && !pending) setRequest({ offsets, revision: page.revision })
  }

  return <section onKeyDownCapture={shortcuts} className="workbench-file workbench-text-file" aria-label={`大文件 ${file.name}`}>
    <header>
      <span className="min-w-0 flex-1 truncate" title={file.path}>{file.path}</span>
      <div className="workbench-file-actions">
        <button type="button" onClick={reload}>重新读取</button>
        <button type="button" disabled={!page || pending} onClick={() => editor.current?.find()}>查找本页</button>
      </div>
    </header>
    {loaded?.error && <p className="workbench-file-notice text-danger" role="alert">{loaded.error}</p>}
    <div className="workbench-file-content" aria-busy={pending}>
      {page && <WorkspaceMonacoView key={page.offset} filename={file.name} language={language} value={page.content}
        editing readOnly wrapLines={wrap} handle={editor} />}
    </div>
    <footer className="workbench-file-status">
      <span role="status">{pending ? '正在读取…' : page ? `只读 · 第 ${request.offsets.length} 页` : '只读'} · {languageName}</span>
      <button type="button" disabled={pending || !page || request.offsets.length < 2}
        onClick={() => openOffsets(request.offsets.slice(0, -1))}>上一页</button>
      <button type="button" disabled={pending || page?.nextOffset == null}
        onClick={() => { if (page?.nextOffset != null) openOffsets([...request.offsets, page.nextOffset]) }}>下一页</button>
    </footer>
  </section>
}
