import { usePopupPosition } from '../feedback/use-popup-position'
import { navigateMenu } from '../feedback/menu-navigation'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, ChevronDown, Images, Move, UserRound, UserRoundCheck } from 'lucide-react'
import type { CharacterConfigurationView } from '../../lib/character-navigation'

export interface WorkbenchCharacterActions {
  origin: 'local' | 'mon'
  name?: string
  onConfigure?(view: CharacterConfigurationView): void
  onOpenRoster?(): void
  onShowPortrait(): void
  editing: boolean
  onToggleEditing(): void
}

export function WorkbenchCharacterMenu({ origin, name, onConfigure, onOpenRoster, portraitVisible, onTogglePortrait, editing, onToggleEditing }: Omit<WorkbenchCharacterActions, 'onShowPortrait'> & {
  portraitVisible: boolean; onTogglePortrait(): void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null)
  const first = useRef(0), id = useId()
  const items = origin === 'local' && onConfigure ? [
    { label: '基本信息', Icon: UserRound, run: () => onConfigure('basic') },
    { label: '完整角色', Icon: BookOpen, run: () => onConfigure('complete') },
    { label: '视觉资源', Icon: Images, run: () => onConfigure('visual') },
  ] : onOpenRoster ? [{ label: '值日生', Icon: UserRoundCheck, run: onOpenRoster }] : []
  usePopupPosition(menu, trigger, open)
  useLayoutEffect(() => {
    const panel = menu.current
    if (!open || !panel) return
    const buttons = panel.querySelectorAll<HTMLButtonElement>('button')
    buttons[first.current < 0 ? buttons.length - 1 : 0]?.focus()
  }, [open])
  const choose = (run: () => void) => { setOpen(false); run() }
  const toggleLabel = portraitVisible ? '隐藏角色栏' : '显示角色栏'
  return <div className="workbench-character-control" role="group" aria-label="角色控制">
    <button type="button" className="workbench-icon workbench-character-toggle" aria-label={toggleLabel} title={toggleLabel}
      aria-pressed={portraitVisible} onClick={() => choose(onTogglePortrait)}><UserRound size={16}/></button>
    <button ref={trigger} type="button" className="workbench-command workbench-character-more" aria-label="角色" title="角色菜单"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { first.current = 0; setOpen(value => !value) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault(); first.current = event.key === 'ArrowUp' ? -1 : 0; setOpen(true)
        }
      }}><ChevronDown size={14}/></button>
    {open && <div ref={menu} id={id} role="menu" aria-label="角色菜单" popover="auto" className="eden-menu workbench-character-menu surface-scrollbars"
      onToggle={event => { if (event.newState === 'closed' && event.currentTarget.isConnected) setOpen(false) }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); return }
        if (event.key === 'Tab') { setOpen(false); trigger.current?.focus(); return }
        navigateMenu(event)
      }}>
      <p className="workbench-character-name">{name || '角色'}</p>
      {items.map(({ label, Icon, run }) => <button key={label} type="button" role="menuitem" onClick={() => choose(run)}><Icon size={16}/>{label}</button>)}
      {!!items.length && <div role="separator"/>}
      <button type="button" role="menuitemcheckbox" aria-label="角色移动" aria-checked={editing} title="开启后可拖动、缩放和旋转角色。Esc 结束调整" onClick={() => choose(onToggleEditing)}>
        <Move size={16}/><span className="flex-1">角色移动</span><small className="text-text-muted">{editing ? '开启' : '关闭'}</small>
      </button>
    </div>}
  </div>
}
