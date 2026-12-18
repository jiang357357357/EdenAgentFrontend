import { useLayoutEffect, useRef } from "react"

export function useDialogLayer(modal = true) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    const previous = document.activeElement
    if (modal) element.showModal()
    else element.show()
    const first = element.querySelector<HTMLElement>("[data-initial-focus]")
    first?.focus()
    if (first instanceof HTMLInputElement && first.type === "text") first.select()
    return () => {
      element.close()
      if (previous instanceof HTMLElement && previous.isConnected && document.activeElement === document.body)
        previous.focus({ preventScroll: true })
    }
  }, [modal])
  return dialog
}

export async function leaveDialog(element: HTMLDialogElement | null, done: () => void) {
  if (!element?.open || element.hasAttribute("data-leaving")) return
  element.dataset.leaving = ""
  const animations = element.getAnimations().filter(animation =>
    animation instanceof CSSAnimation && animation.animationName === "action-dialog-exit")
  await Promise.allSettled(animations.map(animation => animation.finished))
  if (element.open && element.isConnected) done()
}
