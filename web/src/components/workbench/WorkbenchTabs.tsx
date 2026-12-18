import type { TabMenuTarget } from './FileTabMenu'
import { FileText, Folder, FolderSync, Globe, MessageSquare, PanelsTopLeft, Plus, X, ArrowRightToLine, ArrowLeftToLine } from 'lucide-react'
import { ExtensionTabIcon } from '../plugin-ui/ExtensionIcon'
import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { startTitle, type EditorGroup, type WorkbenchTab } from './workbench-state'
import { canPlaceDocument, movableDocument } from './plugin-placement'
import { hasWorkbenchTabDrag, workbenchTabDragType, type WorkbenchTabDrag } from './workbench-tab-drag'
import { WorkbenchEditorMenu } from './WorkbenchEditorMenu'
import type { WorkbenchCloseMode } from './use-workbench-close'

export function WorkbenchTabs({ tabs, active, title, dropGroup, drag, onSelect, onClose, onMove, onMerge, onTabContextMenu, onCloseGroup, canCloseSaved, onNewTab, dirty, mainGroup='main', toolbar }: {
  tabs: WorkbenchTab[]; active: string | null; title: string
  dropGroup: EditorGroup; drag: WorkbenchTabDrag
  onSelect: (id: string) => void; onClose: (id: string) => void; onMove: (id: string, group: EditorGroup, before?: string) => void
  onMerge?:()=>void;onTabContextMenu(target:TabMenuTarget):void;dirty:(id:string)=>boolean;mainGroup?:string
  onCloseGroup:(mode:WorkbenchCloseMode)=>void;canCloseSaved:(id:string)=>boolean
  toolbar?:ReactNode; onNewTab?:()=>void
}) {
  const current = tabs.find(tab => tab.id === active)
  const other = current?.group === 'auxiliary'||current?.group==='panel' ? mainGroup : 'auxiliary'
  const moveLabel = other==='auxiliary'?'将当前页面移至侧边工具':'将当前页面移至侧边面板'
  const [insertion, setInsertion] = useState<{ group: string; before?: string }>()
  const dragging = Boolean(drag.tab)
  useEffect(() => { if (!dragging) setInsertion(undefined) }, [dragging])
  const hint = dragging ? insertion : undefined
  const lastInGroup = hint && tabs.filter(tab => tab.group === hint.group).at(-1)?.id

  function destination(event: DragEvent<HTMLElement>) {
    if (!drag.tab || !hasWorkbenchTabDrag(event.dataTransfer)) return
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-workbench-tab-id]') : null
    const index = element ? tabs.findIndex(tab => tab.id === element.dataset.workbenchTabId) : -1
    const tab = tabs[index]
    const group = tab?.group ?? dropGroup
    if (!canPlaceDocument(drag.tab, group)) return
    const bounds = element?.getBoundingClientRect()
    const after = tab && bounds && tab.id !== drag.tab.id && event.clientX >= bounds.left + bounds.width / 2
    const before = after ? tabs.slice(index + 1).find(item => item.group === group && item.id !== drag.tab?.id)?.id : tab?.id
    return { group, before }
  }

  function dragOver(event: DragEvent<HTMLElement>) {
    const next = destination(event)
    if (!next) { setInsertion(undefined); return }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setInsertion(previous => previous?.group === next.group && previous.before === next.before ? previous : next)
  }

  function drop(event: DragEvent<HTMLElement>) {
    const target = destination(event)
    if (!target || event.dataTransfer.getData(workbenchTabDragType) !== drag.tab?.id) return
    event.preventDefault()
    setInsertion(undefined)
    drag.move(target.group, target.before)
  }

  return <header className="workbench-tabs" data-launcher={onNewTab ? '' : undefined} data-drop-empty={hint && !lastInGroup ? '' : undefined}
    onDragOver={dragOver} onDrop={drop}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setInsertion(undefined)
    }}>
    <div className="workbench-tablist surface-scrollbars" role="tablist" aria-label={title + '标签'}>
      {tabs.map(tab => {
        const Icon = tab.kind === 'shared-file' ? FolderSync : tab.kind === 'chat' ? MessageSquare : tab.kind === 'file' ? FileText : tab.kind === 'browser' ? Globe : tab.kind === 'start' ? Plus : tab.kind === 'workspace' ? Folder : PanelsTopLeft
        return <div key={tab.id} className="workbench-tab" data-workbench-tab-id={tab.id} data-active={tab.id === active} data-start={tab.kind==='start'?'' : undefined}
          data-dirty={dirty(tab.id)} draggable={movableDocument(tab)}
          data-drop-before={hint?.before === tab.id ? '' : undefined}
          data-drop-after={hint && !hint.before && lastInGroup === tab.id ? '' : undefined}
          onMouseDown={event => {
            // Native focus can scroll a partially visible tab, dismissing the menu as it opens.
            if (tab.kind === "file" && event.button === 2) event.preventDefault()
          }}
          onContextMenu={event => {
            event.preventDefault()
            onSelect(tab.id)
            const anchor = event.currentTarget.querySelector<HTMLElement>('[role=tab]') ?? undefined
            const bounds = anchor?.getBoundingClientRect()
            const keyboard = event.clientX === 0 && event.clientY === 0
            onTabContextMenu({ tabId: tab.id, anchor, x: keyboard && bounds ? bounds.left : event.clientX,
              y: keyboard && bounds ? bounds.bottom : event.clientY })
          }}
          onDragStart={event => {
            if (!movableDocument(tab)) { event.preventDefault(); return }
            event.dataTransfer.setData(workbenchTabDragType, tab.id)
            event.dataTransfer.effectAllowed = 'move'
            drag.start(tab.id)
          }}
          onDragEnd={() => { setInsertion(undefined); drag.end() }}>
          <button id={`wb-tab-${encodeURIComponent(tab.id)}`} type="button" role="tab" aria-selected={tab.id === active}
            aria-controls={`wb-panel-${encodeURIComponent(tab.id)}`} tabIndex={tab.id === active ? 0 : -1}
            title={tab.title} onClick={() => onSelect(tab.id)} onKeyDown={event => {
              const index = tabs.findIndex(item => item.id === tab.id)
              const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
              if (next >= 0) { event.preventDefault(); onSelect(tabs[next].id); document.getElementById(`wb-tab-${encodeURIComponent(tabs[next].id)}`)?.focus() }
            }}>{tab.kind === 'plugin' ? <ExtensionTabIcon viewKey={tab.viewKey} /> : <Icon size={15} />}
            <span>{tab.pinned?'📌 ':''}{tab.title}</span>{dirty(tab.id)&&<span aria-label="未保存修改">●</span>}</button>
          <button type="button" aria-label={`关闭标签 ${tab.title}`} title="关闭标签" onClick={() => onClose(tab.id)}><X size={14} /></button>
        </div>
      })}
      {!tabs.length && (onNewTab ? <span className="workbench-start-tab-label"><Plus size={14} aria-hidden="true" />{startTitle}</span>
        : <span className="px-4 text-xs text-text-muted">{title}</span>)}
    </div>
    {onNewTab&&<button type="button" className="workbench-icon workbench-new-tab" title={startTitle} aria-label={startTitle} onClick={onNewTab}><Plus size={16} /></button>}
    {toolbar}
    <div className="workbench-layout-actions">{current && movableDocument(current) && canPlaceDocument(current,other) && <button type="button" className="workbench-icon" aria-label={moveLabel}
      title={moveLabel} onClick={() => onMove(current.id, other)}>
      {other === 'auxiliary' ? <ArrowRightToLine size={16} /> : <ArrowLeftToLine size={16} />}</button>}
    {onMerge&&<button type="button" className="workbench-icon" aria-label="合并编辑组" onClick={onMerge}><X size={14}/></button>}
    </div>
    <WorkbenchEditorMenu tabs={tabs.filter(tab=>tab.group===dropGroup)} active={active} onSelect={onSelect}
      onCloseGroup={onCloseGroup} dirty={dirty} canCloseSaved={canCloseSaved}/>
  </header>
}
