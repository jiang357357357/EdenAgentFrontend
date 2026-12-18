import { useLayoutEffect, useRef, type RefObject } from "react"

/** Keep nested listboxes in control of Escape and leave focus alone on outside clicks. */
export function usePopupDismiss(panel: RefObject<HTMLElement | null>, getTrigger: () => HTMLElement | null,
  onClose: () => void, open = true) {
  const current = useRef({ onClose, getTrigger })
  useLayoutEffect(() => { current.current = { onClose, getTrigger } })
  useLayoutEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) &&
        !current.current.getTrigger()?.contains(event.target)) current.current.onClose()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      const trigger = current.current.getTrigger()
      current.current.onClose()
      trigger?.focus({ preventScroll: true })
    }
    window.addEventListener("pointerdown", outside)
    window.addEventListener("keydown", escape)
    return () => {
      window.removeEventListener("pointerdown", outside)
      window.removeEventListener("keydown", escape)
    }
  }, [panel, open])
}
