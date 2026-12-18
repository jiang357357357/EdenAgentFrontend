import { ChevronDown, ChevronRight, File, Folder, FolderOpen, Search } from 'lucide-react'
import type { MouseEventHandler, Ref } from 'react'

export function FileTreeFilter({ value, onChange, disabled, label = '筛选文件' }: {
  value: string; onChange(value: string): void; disabled?: boolean; label?: string
}) {
  return <label className="workbench-workspace-filter"><Search size={16} aria-hidden="true" />
    <input type="search" placeholder={label + '…'} aria-label={label} value={value} disabled={disabled}
      onChange={event => onChange(event.target.value)} />
  </label>
}

export function FileTreeRow({ buttonRef, name, path, depth, expanded, selected, onClick, onContextMenu }: {
  buttonRef?: Ref<HTMLButtonElement>; name: string; path: string; depth: number; expanded?: boolean
  selected: boolean; onClick(): void; onContextMenu?: MouseEventHandler<HTMLButtonElement>
}) {
  const Arrow = expanded ? ChevronDown : ChevronRight
  const Icon = expanded === undefined ? File : expanded ? FolderOpen : Folder
  return <button ref={buttonRef} type="button" onClick={onClick} onContextMenu={onContextMenu}
    aria-expanded={expanded} aria-current={selected ? 'true' : undefined} title={path}
    className="workbench-workspace-tree-row"
    style={{ paddingLeft: `${0.55 + depth * 0.85}rem` }}>
    {expanded === undefined ? <span className="w-4 shrink-0" /> : <Arrow size={16} aria-hidden="true" />}
    <Icon size={16} className={expanded === undefined ? 'shrink-0' : 'shrink-0 text-accent/80'} aria-hidden="true" />
    <span className="truncate">{name}</span>
  </button>
}
