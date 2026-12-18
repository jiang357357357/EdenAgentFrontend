import { usePopupPosition } from '../feedback/use-popup-position'
import { usePopupDismiss } from '../feedback/use-popup-dismiss'
import { useRef, type ReactNode, type RefObject } from 'react'

/** Native top-layer placement keeps group headers from clipping their menus. */
export function ChatToolbarPopover({ anchor, align = 'end', label, className, onClose, children }: {
  anchor: RefObject<HTMLElement | null>; align?: 'start' | 'end'; label: string; className: string; onClose(): void; children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  usePopupDismiss(panel, () => anchor.current?.querySelector('button') ?? null, onClose)
  usePopupPosition(panel, anchor, true, { align })
  return <div ref={panel} popover="manual" role="dialog" aria-label={label} className={`eden-popover surface-scrollbars ${className}`}
    style={{ position: 'fixed', margin: 0, inset: 'auto', overflowY: 'auto' }}
    onToggle={event => { if (event.newState === 'closed') onClose() }}>{children}</div>
}
