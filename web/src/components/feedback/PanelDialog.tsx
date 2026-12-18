import { useId, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { X, type LucideIcon } from "lucide-react"
import { leaveDialog, useDialogLayer } from "./use-dialog-layer"

interface PanelProps {
  title: string
  icon?: LucideIcon
  actions?: ReactNode
  children: ReactNode
  onClose(): void
  dismissible?: boolean
  modal?: boolean
  closeOnBackdrop?: boolean
  closeLabel?: string
  size?: "compact" | "medium" | "normal" | "wide"
  layout?: "default" | "form" | "custom"
  className?: string
}

export function PanelDialog({ title, icon: Icon, actions, onClose, children, dismissible = true, modal = true,
  closeOnBackdrop = true, closeLabel, size = "normal", layout = "default", className = "" }: PanelProps) {
  const dialog = useDialogLayer(modal)
  const heading = useId()
  const close = () => { if (dismissible) void leaveDialog(dialog.current, onClose) }
  const custom = layout === "custom"
  const content = <dialog ref={dialog} className={`panel-dialog desktop-no-drag ${className}`} data-size={size}
    aria-modal={modal} aria-label={custom ? title : undefined} aria-labelledby={custom ? undefined : heading}
    onKeyDown={event => {
      event.stopPropagation()
      if (!modal && event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close() }
    }}
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => {
      event.stopPropagation()
      if (event.target !== event.currentTarget || !modal || !closeOnBackdrop) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
    }}>
    {!custom && <header className="panel-dialog-header">
      {Icon && <span className="action-dialog-symbol"><Icon size={20} aria-hidden="true" /></span>}
      <h2 id={heading}>{title}</h2>
      {actions}
      <button type="button" aria-label={closeLabel ?? `关闭${title}`} disabled={!dismissible} onClick={close}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>}
    {layout === "default" ? <div className="panel-dialog-body surface-scrollbars">{children}</div> : children}
  </dialog>
  return typeof document === "undefined" ? content : createPortal(content, document.body)
}
