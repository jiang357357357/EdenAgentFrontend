import { useLayoutEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { navigateMenu } from "./menu-navigation"

interface Props {
  label: string
  x: number
  y: number
  anchor?: HTMLElement
  busy?: boolean
  onClose(): void
  children: ReactNode
}

export function ContextMenu({ x, y, label, anchor, busy, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useLayoutEffect(() => { close.current = onClose }, [onClose])
  useLayoutEffect(() => {
    const menu = panel.current!
    const previous = anchor ?? document.activeElement
    const place = () => {
      menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + "px"
      menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + "px"
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true })
    const dismiss = () => close.current()
    const outside = (event: Event) => {
      if (!(event.target instanceof Node && menu.contains(event.target))) dismiss()
    }
    document.addEventListener("pointerdown", outside, true)
    window.addEventListener("scroll", outside, true)
    window.addEventListener("resize", dismiss)
    window.addEventListener("blur", dismiss)
    return () => {
      observer.disconnect()
      document.removeEventListener("pointerdown", outside, true)
      window.removeEventListener("scroll", outside, true)
      window.removeEventListener("resize", dismiss)
      window.removeEventListener("blur", dismiss)
      if (previous instanceof HTMLElement && previous.isConnected &&
        (menu.contains(document.activeElement) || document.activeElement === document.body)) previous.focus({ preventScroll: true })
    }
  }, [anchor, x, y])
  return createPortal(<div ref={panel} role="menu" aria-label={label} aria-busy={busy} className="eden-menu eden-context-menu surface-scrollbars desktop-no-drag"
    onClick={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}
    onKeyDown={event => {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      } else navigateMenu(event)
    }}>{children}</div>, document.body)
}
