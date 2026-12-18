import { RefreshCw, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getRuntimeOriginRevision, getStoredRuntimeOrigin } from '../../lib/runtime-origin'
import { readSharedDirectory, type SharedFileTarget, type SharedWorkspaceStatus } from '../../lib/shared-workspace-client'
import { FileTreeFilter } from '../layout/FileTreeControls'
import { useSharedWorkspace, type SharedWorkspaceScope } from './use-shared-workspace'
import { sharedWorkspaceLabel } from './shared-workspace-view'
import { SharedWorkspaceFiles } from './SharedWorkspaceFiles'

type Selection = Awaited<ReturnType<typeof readSharedDirectory>>
interface Props {
  sessionId: string
  filter: string
  onFilter(value: string): void
  onOpen(scope: SharedWorkspaceScope): void
  onPreview(target: SharedFileTarget): void
  selected?: SharedFileTarget
}

export function SharedWorkspaceEntry(props: Props) {
  const { sessionId } = props
  const [selection, setSelection] = useState<Selection>()
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const local = getStoredRuntimeOrigin() === 'local'
  const refresh = () => { setSelection(undefined); setError(''); setReload(value => value + 1) }
  useEffect(() => {
    if (!sessionId || local) return
    let active = true
    const revision = getRuntimeOriginRevision()
    const current = () => active && revision === getRuntimeOriginRevision()
    const changed = () => { if (!current()) refresh() }
    void readSharedDirectory(sessionId).then(value => {
      if (current()) setSelection(value)
    }).catch(reason => { if (current()) setError(String(reason)) })
    window.addEventListener('edenagent:shared-directory-changed', refresh)
    window.addEventListener('edenagent:account-changed', changed)
    window.addEventListener('edenagent:runtime-origin-changed', changed)
    window.addEventListener('storage', changed)
    return () => {
      active = false
      window.removeEventListener('edenagent:shared-directory-changed', refresh)
      window.removeEventListener('edenagent:account-changed', changed)
      window.removeEventListener('edenagent:runtime-origin-changed', changed)
      window.removeEventListener('storage', changed)
    }
  }, [sessionId, local, reload])
  if (!selection || !sessionId || local) return <div className="workbench-workspace-tree-list">
    <p role={error ? 'alert' : 'status'}>{local ? '请登录伊甸园账号使用共享资料库' : !sessionId ? '请先选择会话' : error || '正在读取共享资料库…'}
      {error && <button type="button" onClick={refresh}>重试</button>}</p>
  </div>
  return <SharedEntryStatus key={selection.revision} {...props} selection={selection} refreshDirectory={refresh} />
}

function syncIndicator(status: SharedWorkspaceStatus | null) {
  if (!status?.available || !status.bound) return ['未连接', 'bg-text-muted']
  if (status.conflicts || status.state === 'conflict') return [status.conflicts ? status.conflicts + ' 个冲突' : '有冲突', 'bg-warning']
  if (status.paused) return ['已暂停', 'bg-warning']
  if (status.state === 'offline') return ['离线', 'bg-text-muted']
  if (status.error) return ['同步失败', 'bg-danger']
  if (status.state === 'syncing') return ['同步中', 'bg-accent motion-safe:animate-pulse']
  if (status.pending) return [status.pending + ' 项待同步', 'bg-warning']
  return status.lastSync ? ['已同步', 'bg-success'] : ['等待同步', 'bg-text-muted']
}

function SharedEntryStatus({ sessionId, onOpen, onPreview, selected, selection, filter, onFilter, refreshDirectory }:
  Props & { selection: Selection; refreshDirectory(): void }) {
  const scope = { directoryPath: selection.path, sessionId }
  const owner = useSharedWorkspace(scope, { onPostureDirectoryChanged: refreshDirectory, directoryRevision: selection.revision })
  const { status, posture, error, loading } = owner.state
  const [revision, setRevision] = useState(0)
  const bound = status?.available && status.bound && status.spaceId && posture && owner.isCurrent()
  const [label, dot] = syncIndicator(status)
  const feedback = error || selection.error || sharedWorkspaceLabel(status)
  const manage = () => { if (owner.isCurrent()) onOpen(scope) }
  return <>
    <div className="workbench-workspace-tree-header">
      <div role="status" title={feedback || selection.path} className="flex min-w-0 flex-1 items-center gap-2 px-2 text-xs text-text-muted">
        <span className={'h-2 w-2 shrink-0 rounded-full ' + dot} /><span className="truncate">{loading ? '读取中' : label}</span>
      </div>
      <button type="button" className="workbench-icon" aria-label="刷新共享文件" title="刷新共享文件"
        onClick={() => { void owner.refresh(); setRevision(value => value + 1) }}><RefreshCw size={15} /></button>
      <button type="button" className="workbench-icon" aria-label="打开共享资料库管理" title="打开共享资料库管理" onClick={manage}><Settings2 size={16} /></button>
    </div>
    <FileTreeFilter label="搜索共享文件" value={filter} onChange={onFilter} disabled={!bound} />
    <div className="workbench-workspace-tree-list surface-scrollbars">
      {(error || !bound) && feedback && <p role={error ? 'alert' : 'status'}>{feedback}</p>}
      {!loading && !bound && <button className="workbench-workspace-choose text-sm" type="button" onClick={manage}>管理共享资料库</button>}
      {bound && status?.spaceId && <SharedWorkspaceFiles key={status.spaceId} scope={scope} spaceId={status.spaceId}
        directoryRevision={selection.revision} lastSync={status.lastSync} revision={revision} isCurrent={owner.isCurrent}
        filter={filter} onPreview={onPreview} selected={selected} />}
    </div>
  </>
}
