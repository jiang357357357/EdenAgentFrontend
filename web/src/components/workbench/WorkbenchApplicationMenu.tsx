import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Menu } from 'lucide-react'
import type { WorkbenchCommand } from './WorkbenchDialogs'

type MenuEntry = { id: string; label: string; shortcut?: string; checked?: boolean; children?: MenuEntry[]; disabled?: boolean }
const compactMenuQuery = '(max-width: 700px)'

export function WorkbenchApplicationMenu({ commands, zoomPercent, canSave, run }: {
  commands: WorkbenchCommand[]
  zoomPercent?: number
  canSave: boolean
  run(id: string): void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const focusNext = useRef<{ depth: number; id?: string; last?: boolean } | null>(null)
  const id = useId()
  const [path, setPath] = useState<string[] | null>(null)
  const byId = new Map(commands.map(command => [command.id, command]))
  const items = (...definitions: [id: string, label?: string][]): MenuEntry[] => definitions.flatMap(([id, label]) => {
    const command = byId.get(id)
    return command ? [{ id, label: label ?? command.title, shortcut: command.shortcut, checked: command.checked, disabled: id === 'document.save' && !canSave }] : []
  })
  const zoom = items(['zoom.in', '放大'], ['zoom.out', '缩小'], ['zoom.reset', '重置缩放'])
  const view = [...(zoom.length ? [{ id: 'zoom', label: '缩放', children: zoom }] : []),
    ...items(['editor.action.toggleWordWrap'], ['file.preview'], ['file.previewSide'], ['layout.columns'], ['sidebar.toggle'], ['sideEditor.toggle'], ['auxiliary.toggle'], ['panel.toggle'])]
  const root: MenuEntry[] = [
    { id: 'sessions', label: '会话', children: items(['chat.new', '新建会话']) },
    { id: 'file', label: '文件', children: items(['document.save', '保存'], ['document.close', '关闭当前页面']) },
    { id: 'edit', label: '编辑', children: items(['editor.action.formatDocument']) },
    { id: 'view', label: '查看', children: view },
  ].filter(entry => entry.children.length > 0)

  const open = path !== null
  useLayoutEffect(() => {
    const overlay = popup.current, button = trigger.current
    if (!open || !overlay || !button) return
    const position = () => {
      const rect = button.getBoundingClientRect()
      overlay.style.left = Math.max(8, rect.left) + 'px'
      overlay.style.top = (rect.bottom + 6) + 'px'
      overlay.style.setProperty('--workbench-menu-height', Math.max(24, innerHeight - rect.bottom - 14) + 'px')
    }
    position()
    overlay.showPopover()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [open])

  useLayoutEffect(() => {
    if (!focusNext.current) return
    const pending = focusNext.current
    focusNext.current = null
    const panel = popup.current?.querySelector(`[data-menu-depth="${pending.depth}"]`)
    const available = Array.from(panel?.querySelectorAll<HTMLButtonElement>('button[data-menu-entry]:not(:disabled)') ?? [])
    const target = pending.id ? available.find(button => button.dataset.menuEntry === pending.id)
      : pending.last ? available.at(-1) : available[0]
    target?.focus()
  }, [path])

  function dismiss() { trigger.current?.focus(); setPath(null) }
  function openMenu(last = false) { focusNext.current = { depth: 0, last }; setPath([]) }
  function activate(entry: MenuEntry, depth: number, focus: boolean) {
    if (!focus) {
      const next = (path ?? []).slice(0, depth)
      if (entry.children) next.push(entry.id)
      setPath(next)
      return
    }
    if (entry.children) {
      focusNext.current = { depth: depth + 1 }
      setPath([...(path ?? []).slice(0, depth), entry.id])
    } else {
      dismiss()
      run(entry.id)
    }
  }
  function back(depth: number) {
    if (!depth) { dismiss(); return }
    focusNext.current = { depth: depth - 1, id: path?.[depth - 1] }
    setPath((path ?? []).slice(0, depth - 1))
  }
  function handleKeys(event: KeyboardEvent<HTMLDivElement>, entries: MenuEntry[], depth: number) {
    if (event.key === 'Tab') { dismiss(); return }
    if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      event.preventDefault()
      back(depth)
      return
    }
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-menu-entry]:not(:disabled)'))
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowRight') {
      const entry = entries.find(item => item.id === buttons[index]?.dataset.menuEntry)
      if (entry?.children) { event.preventDefault(); activate(entry, depth, true) }
      return
    }
    const next = event.key === 'ArrowDown' ? (index + 1) % buttons.length
      : event.key === 'ArrowUp' ? (index + buttons.length - 1) % buttons.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : -1
    if (next >= 0) { event.preventDefault(); buttons[next]?.focus() }
  }

  const layers = [{ label: '工作台菜单', entries: root }]
  for (const item of path ?? []) {
    const branch = layers.at(-1)?.entries.find(entry => entry.id === item)
    if (!branch?.children?.length) break
    layers.push({ label: branch.label, entries: branch.children })
  }

  return <>
    <button ref={trigger} type="button" className="workbench-icon desktop-no-drag" title="工作台菜单" aria-label="工作台菜单"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { if (open) dismiss(); else openMenu() }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openMenu(event.key === 'ArrowUp') }
      }}><Menu size={18} /></button>
    {open && <div ref={popup} id={id} popover="auto" className="workbench-app-menu desktop-no-drag"
      onToggle={event => { if (event.newState === 'closed') setPath(null) }}>
      {layers.map(({ label, entries }, depth) => <div key={label} role="menu" aria-label={label}
        className="eden-menu workbench-app-menu-panel surface-scrollbars" data-menu-depth={depth} data-current={depth === layers.length - 1}
        onKeyDown={event => handleKeys(event, entries, depth)}>
        {depth > 0 && <button type="button" role="menuitem" className="workbench-app-menu-back" onClick={() => back(depth)}>
          <ChevronLeft size={14} /><span>返回</span>
        </button>}
        {entries.map(entry => <button key={entry.id} type="button" role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={entry.checked} data-menu-entry={entry.id} disabled={entry.disabled}
          aria-haspopup={entry.children ? 'menu' : undefined} aria-expanded={entry.children ? path[depth] === entry.id : undefined}
          onPointerEnter={event => {
            if (event.pointerType === 'mouse' && !matchMedia(compactMenuQuery).matches) activate(entry, depth, false)
          }}
          onClick={() => activate(entry, depth, true)}>
          {entry.checked && <Check size={14} aria-hidden="true" />}
          <span>{entry.label}</span>
          {entry.id === 'zoom' && <small>{zoomPercent}%</small>}
          {entry.children ? <ChevronRight size={14} /> : entry.shortcut && <kbd>{entry.shortcut}</kbd>}
        </button>)}
      </div>)}
    </div>}
  </>
}
