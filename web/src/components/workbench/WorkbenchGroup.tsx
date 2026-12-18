import type { TabMenuTarget } from './FileTabMenu'
import { useCallback, useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { FolderTree } from 'lucide-react'
import { WorkbenchTabs } from './WorkbenchTabs'
import { WorkbenchWorkspaceTree, type WorkbenchWorkspaceTreeOptions } from './WorkbenchWorkspaceTree'
import type { WorkbenchTab } from './workbench-state'
import { canPlaceDocument } from './plugin-placement'
import { hasWorkbenchTabDrag, tabDropZone, workbenchTabDragType, type TabDropZone, type WorkbenchTabDrag } from './workbench-tab-drag'
import type { WorkbenchCloseMode } from './use-workbench-close'

export function WorkbenchGroup({ id, title, tabs, active, empty, onNewTab, workspaceTree, workspaceTreeOnly, dropGroup=id, drag, canSplit, onTarget, onToolbarTarget, onFocus, onSelect, onClose, onMove, onMerge, onTabContextMenu, onCloseGroup, canCloseSaved, dirty, mainGroup }: {
  id:string;title:string;tabs:WorkbenchTab[];active:string|null;onTarget(id:string,element:HTMLDivElement|null):void
  empty?:ReactNode;onNewTab?:()=>void
  workspaceTree?:WorkbenchWorkspaceTreeOptions;workspaceTreeOnly?:boolean
  dropGroup?:string;drag:WorkbenchTabDrag;canSplit:boolean
  onToolbarTarget(id:string,element:HTMLDivElement|null):void
  onFocus(id:string):void;onSelect(id:string):void;onClose(id:string):void;onMove(id:string,group:string,before?:string):void
  onMerge?:()=>void;onTabContextMenu(target:TabMenuTarget):void;dirty(id:string):boolean;mainGroup:string
  onCloseGroup(group:string,mode:WorkbenchCloseMode):void;canCloseSaved(id:string):boolean
}) {
  const bind=useCallback((element:HTMLDivElement|null)=>onTarget(id,element),[id,onTarget])
  const bindToolbar=useCallback((element:HTMLDivElement|null)=>onToolbarTarget(id,element),[id,onToolbarTarget])
  const tab = drag.tab
  const treeId = useId()
  const body = useRef<HTMLDivElement>(null)
  const [treeOpen, setTreeOpen] = useState(true)
  const selected = tabs.find(item => item.id === active)
  const treeExpanded = treeOpen || selected?.kind === 'workspace'
  const dropTarget = tab&&canPlaceDocument(tab,dropGroup)&&<WorkbenchTabDropTarget key={tab.id} group={dropGroup} drag={drag}
    canSplit={canSplit&&tabs.some(item=>item.id!==tab.id)}/>
  return <section className="workbench-group" data-group-id={id} role="group" aria-label={title} onFocusCapture={()=>onFocus(id)} onPointerDownCapture={()=>onFocus(id)}>
    <WorkbenchTabs title={title} dropGroup={dropGroup} drag={drag} tabs={tabs} active={active} onSelect={onSelect} onClose={onClose} onMove={onMove} onMerge={onMerge}
      onTabContextMenu={onTabContextMenu} dirty={dirty} mainGroup={mainGroup} onNewTab={onNewTab}
      onCloseGroup={mode=>onCloseGroup(dropGroup,mode)} canCloseSaved={canCloseSaved}
      toolbar={<><div className="workbench-document-actions" ref={bindToolbar}/>
        {workspaceTree && (selected?.kind === 'file'||selected?.kind === 'shared-file') && <button type="button" className="workbench-icon" aria-label="工作区目录树"
          title={treeExpanded ? '收起工作区目录树' : '打开工作区目录树'} aria-controls={treeId} aria-expanded={treeExpanded} onClick={() => setTreeOpen(open => !open)}><FolderTree size={16} /></button>}
      </>}/>
    <div className="workbench-group-body" ref={body} data-workspace-tree-only={workspaceTreeOnly||undefined}>
      <div className="workbench-group-content" ref={bind} hidden={workspaceTreeOnly}>
        {!active&&(empty??<div className="workbench-empty">从标签、文件列表或扩展入口打开页面</div>)}
        {!workspaceTreeOnly&&dropTarget}
      </div>
      {workspaceTree && <WorkbenchWorkspaceTree key={workspaceTree.documentId} {...workspaceTree} id={treeId} hidden={!treeExpanded}
        onPreviewShared={target => {
          if(!workspaceTreeOnly)setTreeOpen((body.current?.clientWidth ?? 0) > 430)
          workspaceTree.onPreviewShared?.(target)
        }}
        onOpenFile={entry => {
          if(!workspaceTreeOnly)setTreeOpen((body.current?.clientWidth ?? 0) > 430)
          workspaceTree.onOpenFile(entry)
        }}/>}
      {workspaceTreeOnly&&dropTarget}
    </div>
  </section>
}

function WorkbenchTabDropTarget({ group, drag, canSplit }: { group: string; drag: WorkbenchTabDrag; canSplit: boolean }) {
  const [zone, setZone] = useState<TabDropZone>()
  const getZone = (event: DragEvent<HTMLDivElement>) =>
    tabDropZone(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY, canSplit)
  return <div className="workbench-tab-drop-target" aria-hidden="true"
    onDragOver={event => {
      if (!hasWorkbenchTabDrag(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setZone(getZone(event))
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setZone(undefined)
    }}
    onDrop={event => {
      if (event.dataTransfer.getData(workbenchTabDragType) !== drag.tab?.id) return
      event.preventDefault()
      event.stopPropagation()
      drag.place(group, getZone(event))
    }}>
    {zone&&<div className="workbench-tab-drop-preview" data-zone={zone}/>}
  </div>
}
