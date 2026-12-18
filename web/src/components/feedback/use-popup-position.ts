import { useLayoutEffect, type RefObject } from "react"

type ElementRef = RefObject<HTMLElement | null>

/** Place fixed menus after measuring them, including when async content changes height. */
export function usePopupPosition(panel: ElementRef, anchor: ElementRef, open: boolean,
  { align = "end", preferAbove = false }: { align?: "start" | "end"; preferAbove?: boolean } = {}) {
  useLayoutEffect(() => {
    const element = panel.current
    const trigger = anchor.current
    if (!open || !element || !trigger) return
    if (element.hasAttribute("popover") && !element.matches(":popover-open")) element.showPopover()
    const place = () => {
      const bounds = trigger.getBoundingClientRect()
      const above = bounds.top - 14
      const below = innerHeight - bounds.bottom - 14
      element.style.maxHeight = Math.max(1, above, below) + "px"
      const { offsetWidth: width, offsetHeight: height } = element
      const up = preferAbove ? height <= above || above > below : height > below && above > below
      const left = align === "start" ? bounds.left : bounds.right - width
      const top = up ? bounds.top - height - 6 : bounds.bottom + 6
      element.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + "px"
      element.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + "px"
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    observer.observe(trigger)
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
    }
  }, [panel, anchor, open, align, preferAbove])
}
