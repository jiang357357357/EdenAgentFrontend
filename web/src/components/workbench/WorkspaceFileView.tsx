import { lazy, Suspense, useEffect, useState } from 'react'
import { readWorkspaceFile, type WorkspaceFileContent } from '../../lib/agent-client'

const WorkspaceTextDocument = lazy(() => import('./WorkspaceTextDocument'))
const WorkspaceLargeFileView = lazy(() => import('./WorkspaceLargeFileView'))

export function WorkspaceFileView({ sessionId, path, title }: { sessionId: string; path: string; title: string }) {
  const [loaded, setLoaded] = useState<{ scope: string; content?: WorkspaceFileContent; error?: string }>()
  const [revision, setRevision] = useState(0)
  const [confirmedScope, setConfirmedScope] = useState('')
  const scope = JSON.stringify([sessionId, path, revision])
  const { content, error } = loaded?.scope === scope ? loaded : {}
  useEffect(() => {
    let active = true
    void readWorkspaceFile(sessionId, path, true).then(value => { if (active) setLoaded({ scope, content: value }) })
      .catch(reason => { if (active) setLoaded({ scope, error: reason instanceof Error ? reason.message : String(reason) }) })
    return () => { active = false }
  }, [sessionId, path, scope])
  const reload = () => setRevision(value => value + 1)
  if (content?.requiresConfirmation && confirmedScope === scope) {
    return <Suspense fallback={<p className="p-5 text-text-muted">正在加载文件查看器…</p>}>
      <WorkspaceLargeFileView key={scope} sessionId={sessionId} file={content} reload={reload} />
    </Suspense>
  }
  if (content && !content.truncated && !content.binary && content.sha256) {
    return <Suspense fallback={<p className="p-5 text-text-muted">正在加载编辑器…</p>}>
      <WorkspaceTextDocument key={scope} sessionId={sessionId} file={content} reload={reload} />
    </Suspense>
  }
  return <section className="workbench-file surface-scrollbars" aria-label={`文件 ${title}`}>
    <header><span className="min-w-0 flex-1 truncate" title={path}>{path}</span><button type="button" onClick={reload}>重新读取</button></header>
    {content?.requiresConfirmation ? <div className="workbench-large-file-prompt">
      <h2>文件过大</h2>
      <p>{(content.size / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 2 })} MiB · 打开后分段只读查看</p>
      <button type="button" onClick={() => setConfirmedScope(scope)}>仍然打开</button>
    </div>
      : error ? <p role="alert" className="p-5 text-danger">{error}</p>
      : !content ? <p className="p-5 text-text-muted">正在读取文件…</p>
        : content.truncated ? <p className="p-5 text-text-muted">文件内容未读取完整，请重新读取。</p>
          : content.binary ? <p className="p-5 text-text-muted">当前文件无法作为 UTF-8 文本打开。</p>
            : <pre className="p-5">{content.content}</pre>}
  </section>
}
