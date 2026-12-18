import { useState, type ComponentPropsWithoutRef, type ReactNode } from "react"
import { CircleAlert } from "lucide-react"
import { ConfirmDialog } from "./ActionDialog"

type Props = Omit<ComponentPropsWithoutRef<"button">, "onClick" | "onConfirm"> & {
  heading: string
  message: ReactNode
  action: string
  onConfirm(): void | Promise<unknown>
}

/** Keep confirmation tied to the originating row and its current permission checks. */
export function DangerButton({ heading, message, action, onConfirm, ...button }: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" {...button} aria-haspopup="dialog" onClick={() => setOpen(true)} />
    {open && <ConfirmDialog danger title={heading} icon={CircleAlert} message={message} action={action}
      disabled={button.disabled} onClose={() => setOpen(false)} onSubmit={async () => { await onConfirm() }} />}
  </>
}
