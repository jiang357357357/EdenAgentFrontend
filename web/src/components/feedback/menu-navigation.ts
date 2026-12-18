import type { KeyboardEvent } from "react"

export function navigateMenu(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
  if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")]
    .filter(item => item.getClientRects().length)
  if (!items.length) return
  event.preventDefault()
  event.stopPropagation()
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
    : event.key === "ArrowDown" ? (current + 1) % items.length : current < 1 ? items.length - 1 : current - 1
  items[next].focus()
}
