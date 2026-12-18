import { FileTreeRow } from './FileTreeControls'
import { useEffect, useRef, useState } from "react"
import { listWorkspaceDirectory, type WorkspaceEntry } from "../../lib/agent-client"
import { NoticeCard, noticeActionClass } from "../feedback"

export function WorkspaceFileTree({ sessionId, entry, depth = 0, onOpenFile, isCurrent, revision = 0, panel }: {
  sessionId: string
  entry: WorkspaceEntry
  depth?: number
  onOpenFile(entry: WorkspaceEntry): void
  isCurrent(): boolean
  revision?: number
  panel: { filter: string; activePath?: string; reveal?: { path: string } }
}) {
  const [open, setOpen] = useState(false)
  const [children, setChildren] = useState<WorkspaceEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const mounted = useRef(false)
  const row = useRef<HTMLButtonElement>(null)
  const requestSequence = useRef(0)
  const observedRevision = useRef(revision)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requestSequence.current++ } }, [])
  const read = async () => {
    if (!isCurrent()) return
    const sequence = ++requestSequence.current
    setLoading(true)
    setError("")
    try {
      const result = await listWorkspaceDirectory(sessionId, entry.path)
      if (mounted.current && isCurrent() && sequence === requestSequence.current) setChildren(result.entries)
    } catch (reason) {
      if (mounted.current && isCurrent() && sequence === requestSequence.current) setError(reason instanceof Error ? reason.message : "读取文件夹失败")
    } finally {
      if (mounted.current && isCurrent() && sequence === requestSequence.current) setLoading(false)
    }
  }
  useEffect(() => {
    if (observedRevision.current === revision) return
    observedRevision.current = revision
    if (open) void read()
    else { requestSequence.current++; setChildren(null); setLoading(false) }
  }, [revision])
  useEffect(() => {
    const target = panel.reveal?.path
    if (!target || !isCurrent()) return
    if (target === entry.path) row.current?.scrollIntoView({ block: 'nearest' })
    if (entry.type === 'directory' && (target === entry.path || target.startsWith(entry.path + '/') || target.startsWith(entry.path + '\\'))) {
      setOpen(true)
      void read()
    }
  }, [panel.reveal, entry.path])
  const toggle = async () => {
    if (!isCurrent()) return
    if (entry.type !== "directory") { onOpenFile(entry); return }
    const nextOpen = !open
    setOpen(nextOpen)
    if (nextOpen && !children && !loading) await read()
  }
  if (panel.filter && entry.type === 'file' && !entry.name.toLocaleLowerCase().includes(panel.filter)) return null
  const selected = entry.path === (panel.reveal?.path ?? panel.activePath)
  return <div>
    <FileTreeRow buttonRef={row} name={entry.name} path={entry.path} depth={depth}
      expanded={entry.type === 'directory' ? open : undefined} selected={selected} onClick={() => void toggle()} />
    {open ? <div>
      {loading ? <div className="py-1 text-xs text-text-muted" style={{ paddingLeft: `${2.4 + depth * 0.85}rem` }}>读取中…</div> : null}
      {error ? <NoticeCard tone="error" title="文件夹读取失败" description={error} className="my-1"
        actions={<button type="button" className={noticeActionClass} onClick={() => void read()} disabled={loading}>重新读取</button>} /> : null}
      {children?.map(child => <WorkspaceFileTree key={child.path} sessionId={sessionId} entry={child} depth={depth + 1} onOpenFile={onOpenFile} isCurrent={isCurrent} revision={revision} panel={panel} />)}
      {children?.length === 0 ? <div className="py-1 text-xs text-text-muted" style={{ paddingLeft: `${2.4 + depth * 0.85}rem` }}>空目录</div> : null}
    </div> : null}
  </div>
}
