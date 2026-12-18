import { Check } from "lucide-react"
import { ContextMenu } from "../feedback/ContextMenu"
import type { WorkbenchCommand } from "./WorkbenchDialogs"

export type TabMenuTarget = { tabId: string; x: number; y: number; anchor?: HTMLElement }

export function FileTabMenu({ target, commands, onClose, onMore }: {
  target: TabMenuTarget
  commands?: WorkbenchCommand[]
  onClose(): void
  onMore(): void
}) {
  return <ContextMenu label="文件操作" x={target.x} y={target.y} anchor={target.anchor} onClose={onClose}>
    {commands?.map(command => <button key={command.id} type="button" tabIndex={-1}
      role={command.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={command.checked}
      onClick={() => { onClose(); void command.run() }}>
      <Check size={15} aria-hidden="true" className={command.checked ? undefined : "invisible"} />
      {command.title}<kbd className="ml-auto pl-3 text-xs text-text-muted">{command.shortcut}</kbd>
    </button>)}
    <div role="separator" className="my-1 border-t border-border" />
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => { onClose(); onMore() }}>
      <span className="pl-6">更多操作…</span>
    </button>
  </ContextMenu>
}
