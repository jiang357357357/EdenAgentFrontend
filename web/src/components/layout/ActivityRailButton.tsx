import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

export function ActivityRailButton({ label, accessibleLabel = label, icon, active, onClick }: {
  label: string
  accessibleLabel?: string
  icon: ReactNode
  active?: boolean
  onClick: () => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const tooltip = useRef<HTMLSpanElement>(null)
  const hoverTimer = useRef<number | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const close = () => {
    window.clearTimeout(hoverTimer.current)
    setOpen(false)
  }
  useEffect(() => () => window.clearTimeout(hoverTimer.current), [])

  useLayoutEffect(() => {
    const button = trigger.current
    const tip = tooltip.current
    const viewport = button?.ownerDocument.defaultView
    if (!open || !button || !tip || !viewport) return

    const position = () => {
      const box = button.getBoundingClientRect()
      if (!box.width || !box.height || box.bottom <= 0 || box.top >= viewport.innerHeight) {
        setOpen(false)
        return
      }
      const left = box.right + 4
      tip.style.left = `${left}px`
      tip.style.maxWidth = `${Math.max(1, Math.min(280, viewport.innerWidth - left - 8))}px`
      const height = tip.offsetHeight
      const top = box.top + (box.height - height) / 2
      tip.style.top = `${Math.max(4, Math.min(top, viewport.innerHeight - height - 4))}px`
    }
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }

    for (const previous of button.ownerDocument.querySelectorAll<HTMLElement>(".activity-rail-tooltip:popover-open")) {
      if (previous !== tip) previous.hidePopover()
    }
    tip.showPopover()
    position()
    viewport.addEventListener("resize", position)
    viewport.addEventListener("scroll", position, true)
    viewport.addEventListener("keydown", dismissOnEscape)
    return () => {
      viewport.removeEventListener("resize", position)
      viewport.removeEventListener("scroll", position, true)
      viewport.removeEventListener("keydown", dismissOnEscape)
    }
  }, [open, label])

  return <>
    <button ref={trigger} type="button"
      aria-label={accessibleLabel} aria-current={active || undefined}
      className="activity-rail-button"
      onPointerEnter={event => {
        const button = event.currentTarget
        if (event.pointerType === "touch" || button.closest("[data-navigation-reveal]")) return
        window.clearTimeout(hoverTimer.current)
        hoverTimer.current = window.setTimeout(() => {
          if (button.matches(":hover") && !button.closest("[data-navigation-reveal]")) setOpen(true)
        }, 180)
      }}
      onPointerLeave={event => {
        window.clearTimeout(hoverTimer.current)
        if (!event.currentTarget.matches(":focus-visible")) setOpen(false)
      }}
      onFocus={event => { if (event.currentTarget.matches(":focus-visible") && !event.currentTarget.closest("[data-navigation-reveal]")) setOpen(true) }}
      onBlur={close}
      onClick={() => { close(); onClick() }}>
      <span className="activity-rail-icon" aria-hidden="true">{icon}</span>
    </button>
    {open && <span ref={tooltip} popover="manual" role="tooltip" aria-hidden="true"
      className="activity-rail-tooltip"
      onToggle={event => { if (event.newState === "closed") setOpen(false) }}>{label}</span>}
  </>
}
