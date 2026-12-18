import { leaveDialog, useDialogLayer } from "./use-dialog-layer"
import { useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { CircleAlert, CircleHelp, LoaderCircle, Pencil, X, type LucideIcon } from "lucide-react"

interface DialogProps {
  title: string
  icon?: LucideIcon
  message?: ReactNode
  action: string
  className?: string
  ariaLabel?: string
  onClose(): void
}

interface SurfaceProps extends DialogProps {
  onSubmit?(): void | Promise<void>
  onSuccess?(): void
  onFailure?(message: string): void
  discard?: { label: string; onClick(): void }
  pendingLabel?: string
  danger?: boolean
  disabled?: boolean
  busy?: boolean
  children?: ReactNode
}

/** Use the browser's modal layer so workbench panels, shortcuts and tab order respect the dialog. */
function DialogSurface({ title, icon: Icon = CircleHelp, message, action, onClose, onSubmit, danger, disabled,
  busy, pendingLabel, onFailure, onSuccess, discard, children, className, ariaLabel }: SurfaceProps) {
  const dialog = useDialogLayer()
  const heading = useId(), description = useId()
  const locked = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const pending = busy || saving
  const isAlert = !onSubmit

  const finish = (done = onClose) => leaveDialog(dialog.current, done)
  const dismiss = (done: () => void) => {
    if (locked.current || busy) return
    locked.current = true
    void finish(done)
  }
  const cancel = () => dismiss(onClose)
  const submit = async () => {
    if (locked.current || disabled || busy) return
    locked.current = true
    setError("")
    try {
      const result = onSubmit?.()
      if (result) { setSaving(true); await result }
    } catch (reason) {
      locked.current = false
      setSaving(false)
      const reasonText = reason instanceof Error ? reason.message : String(reason)
      const report = onFailure ?? setError
      report(reasonText || "请稍后重试。")
      return
    }
    await finish(onSuccess)
  }
  const content = <dialog ref={dialog} className={`action-dialog desktop-no-drag ${className ?? ""}`} data-danger={danger || undefined}
    role={isAlert || danger ? "alertdialog" : "dialog"} aria-label={ariaLabel} aria-labelledby={ariaLabel ? undefined : heading}
    aria-describedby={message ? description : undefined}
    aria-busy={pending || undefined} onCancel={event => { event.preventDefault(); cancel() }}
    onKeyDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) cancel() }}>
    <form onSubmit={event => { event.preventDefault(); event.stopPropagation(); void submit() }}
      onInput={() => { if (error) setError("") }}>
      <header>
        <span className="action-dialog-symbol"><Icon size={20} aria-hidden="true" /></span>
        <h2 id={heading}>{title}</h2>
        <button className="action-dialog-close" type="button" aria-label="关闭" disabled={pending} onClick={cancel}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="action-dialog-content surface-scrollbars">
        {message && <p id={description}>{message}</p>}
        {children && <fieldset disabled={pending}>{children}</fieldset>}
        {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      </div>
      <footer>
        {!isAlert && <button data-initial-focus type="button" disabled={pending} onClick={cancel}>取消</button>}
        {discard && <button type="button" disabled={pending} className="text-danger"
          onClick={() => dismiss(discard.onClick)}>{discard.label}</button>}
        <button data-initial-focus={isAlert || undefined} className="action-dialog-submit" type="submit" disabled={pending || disabled}>
          {saving && <LoaderCircle size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
          {saving && pendingLabel ? pendingLabel : action}
        </button>
      </footer>
    </form>
  </dialog>
  return typeof document === "undefined" ? content : createPortal(content, document.body)
}

export function AlertDialog(props: Omit<DialogProps, "action">) {
  return <DialogSurface icon={CircleAlert} action="知道了" {...props} />
}

interface FormProps extends Omit<SurfaceProps, "onFailure"> {
  onSubmit(): void | Promise<void>
  failureTitle?: string
}

export function ConfirmDialog({ failureTitle, ...props }: FormProps) {
  const [failure, setFailure] = useState("")
  if (failureTitle && failure) return <AlertDialog title={failureTitle} message={failure} onClose={props.onClose} />
  return <DialogSurface {...props} onFailure={failureTitle ? setFailure : undefined} />
}

export function InputDialog({ label, inputId, initialValue = "", maxLength, onSubmit, ...props }:
  Omit<FormProps, "onSubmit" | "children"> & {
    label: string; inputId?: string; initialValue?: string; maxLength?: number
    onSubmit(value: string): void | Promise<void>
  }) {
  const [value, setValue] = useState(initialValue)
  const id = useId()
  return <ConfirmDialog icon={Pencil} {...props} disabled={props.disabled || !value.trim()} onSubmit={() => onSubmit(value.trim())}>
    <label htmlFor={inputId ?? id}>{label}</label>
    <input data-initial-focus id={inputId ?? id} value={value} required maxLength={maxLength} autoComplete="off" spellCheck={false}
      onChange={event => setValue(event.target.value)} />
  </ConfirmDialog>
}
