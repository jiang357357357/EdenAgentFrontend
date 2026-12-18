import { File } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { WorkspaceEntry } from '../../lib/agent-client'
import { WorkspaceExplorer } from '../layout/WorkspaceExplorer'
import { SharedWorkspaceEntry } from '../shared-workspace/SharedWorkspaceEntry'
import type { SharedWorkspaceScope } from '../shared-workspace/use-shared-workspace'
import type { SharedFileTarget } from '../../lib/shared-workspace-client'
import './workbench-workspace-tree.css'

export interface WorkspaceActions {
  isProject(sessionId: string): boolean
  onSelect(sessionId: string): void
  onChanged(sessionId: string): void
}

export interface WorkbenchWorkspaceTreeOptions {
  documentId: string
  sessionId: string
  activePath?: string
  reveal?: { path: string }
  visible: boolean
  onOpenFile(entry: WorkspaceEntry): void
  projectWorkspace?: boolean
  onSelectSession?(sessionId: string): void
  onWorkspaceChanged?(sessionId: string): void
  activeShared?: SharedFileTarget
  onOpenSharedWorkspace?(scope: SharedWorkspaceScope): void
  onPreviewShared?(target: SharedFileTarget): void
}

export function WorkbenchWorkspaceTree({ sessionId, activePath, activeShared, reveal, visible, onOpenFile, projectWorkspace, onSelectSession, onWorkspaceChanged,
  onOpenSharedWorkspace, onPreviewShared, id, hidden }: WorkbenchWorkspaceTreeOptions & {
  id: string; hidden: boolean
}) {
  const [sharedFilter, setSharedFilter] = useState('')
  const [showShared, setShowShared] = useState(!!activeShared)
  const shared = Boolean(showShared && onOpenSharedWorkspace && onPreviewShared)
  useEffect(() => {
    if (activeShared) setShowShared(true)
    else if (activePath) setShowShared(false)
  }, [activeShared?.fileId, activePath])
  useEffect(() => { setSharedFilter('') }, [sessionId])
  useEffect(() => { if (reveal) setShowShared(false) }, [reveal])
  return <aside id={id} className="workbench-workspace-tree" aria-label={shared ? '共享资料库目录树' : '工作区目录树'} hidden={hidden}>
    {onOpenSharedWorkspace && onPreviewShared && <div className="workbench-file-sources" role="tablist" aria-label="文件来源">
      {['工作区文件', '共享资料库'].map((name, index) => <button key={name} type="button" role="tab"
        id={id + '-source-' + index} aria-selected={shared === !!index} tabIndex={shared === !!index ? 0 : -1}
        aria-controls={id + '-files'} onClick={() => setShowShared(!!index)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'Home' ? false : event.key === 'End' ? true : !shared
          setShowShared(next)
          document.getElementById(id + '-source-' + Number(next))?.focus()
        }}>{name}</button>)}
    </div>}
    <div id={id + '-files'} className="workbench-file-source-panel" role={onOpenSharedWorkspace ? 'tabpanel' : undefined}
      aria-labelledby={onOpenSharedWorkspace ? id + '-source-' + Number(shared) : undefined}>
      <div className="workbench-file-source-panel" hidden={shared}>
        <WorkspaceExplorer sessionId={sessionId} visible={visible && !hidden && !shared}
          projectWorkspace={projectWorkspace} onSelect={onSelectSession} onWorkspaceChanged={onWorkspaceChanged}
          activePath={activePath} reveal={reveal} onOpenFile={onOpenFile} />
      </div>
      {shared && visible && !hidden && onOpenSharedWorkspace && onPreviewShared &&
        <SharedWorkspaceEntry sessionId={sessionId} onOpen={onOpenSharedWorkspace} onPreview={onPreviewShared}
          selected={activeShared} filter={sharedFilter} onFilter={setSharedFilter} />}
    </div>
  </aside>
}

export function WorkbenchWorkspacePlaceholder() {
  return <div className="workbench-workspace-placeholder">
    <File size={27} aria-hidden="true" />
    <h2>打开文件</h2>
    <p>从右侧目录树中选择文件</p>
  </div>
}
