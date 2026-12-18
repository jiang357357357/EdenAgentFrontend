import { usePopupPosition } from '../feedback/use-popup-position'
import { navigateMenu } from '../feedback/menu-navigation'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, List, MoreHorizontal, X } from 'lucide-react'
import type { WorkbenchCloseMode } from './use-workbench-close'
import type { WorkbenchTab } from './workbench-state'

export function WorkbenchEditorMenu({ tabs, active, onSelect, onCloseGroup, dirty, canCloseSaved }: {
  tabs: WorkbenchTab[]
  active: string | null
  onSelect(id: string): void
  onCloseGroup(mode: WorkbenchCloseMode): void
  dirty(id: string): boolean
  canCloseSaved(id: string): boolean
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const startAtEnd = useRef(false)
  const [open, setOpen] = useState(false)
  const [showTabs, setShowTabs] = useState(false)

  usePopupPosition(menu, trigger, open)

  useLayoutEffect(() => {
    if (!open) return
    const buttons = menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    if (!buttons?.length) { menu.current?.focus(); return }
    const selected = showTabs ? menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]') : undefined
    const initial = selected ?? buttons[startAtEnd.current ? buttons.length - 1 : 0]
    initial.focus()
  }, [open, showTabs])

  function dismiss() {
    menu.current?.hidePopover()
    setOpen(false)
    setShowTabs(false)
  }

  function closeGroup(mode: WorkbenchCloseMode) {
    dismiss()
    trigger.current?.focus()
    onCloseGroup(mode)
  }

  return <>
    <button ref={trigger} type="button" className="workbench-icon workbench-layout-more" aria-label="编辑组操作" title="编辑组操作"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => {
        if (open) { dismiss(); return }
        startAtEnd.current = false
        setOpen(true)
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        if (!open) {
          startAtEnd.current = event.key === 'ArrowUp'
          setOpen(true)
        }
      }}><MoreHorizontal size={16} /></button>
    {open && <div ref={menu} id={id} popover="auto" role="menu" tabIndex={-1} aria-label={showTabs ? '打开的编辑器' : '编辑组操作'}
      className="eden-menu workbench-editor-menu surface-scrollbars"
      onToggle={event => { if (event.newState === 'closed') { setOpen(false); setShowTabs(false) } }}
      onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          if (event.key === 'Escape') event.preventDefault()
          dismiss()
          trigger.current?.focus()
          return
        }
        navigateMenu(event)
      }}>
      {showTabs ? <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setShowTabs(false)}><ArrowLeft size={15} />返回编辑组操作</button>
        <div role="separator" />
        {tabs.map(tab => <button key={tab.id} type="button" role="menuitemradio" aria-checked={tab.id === active} tabIndex={-1} title={tab.title}
          onClick={() => {
            dismiss()
            onSelect(tab.id)
            document.getElementById(`wb-tab-${encodeURIComponent(tab.id)}`)?.focus()
          }}>
          <Check size={15} data-selected={tab.id === active} aria-hidden="true" />
          <span className="workbench-editor-menu-title">{tab.title}</span>
          {dirty(tab.id) && <span className="workbench-editor-menu-dirty" aria-label="未保存修改">●</span>}
        </button>)}
      </> : <>
        <button type="button" role="menuitem" tabIndex={-1} disabled={!tabs.length} onClick={() => setShowTabs(true)}><List size={15} />显示打开的编辑器</button>
        <div role="separator" />
        <button type="button" role="menuitem" tabIndex={-1} disabled={!tabs.length} onClick={() => closeGroup('all')}><X size={15} />全部关闭</button>
        <button type="button" role="menuitem" tabIndex={-1} disabled={!tabs.some(tab => canCloseSaved(tab.id))}
          onClick={() => closeGroup('saved')}><Check size={15} />关闭已保存</button>
      </>}
    </div>}
  </>
}
