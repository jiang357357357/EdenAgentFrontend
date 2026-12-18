import { useLayoutEffect, useMemo, useRef, type RefObject } from "react"
import type { SessionListRow } from "../../lib/session-list-layout"
import type { Session } from "../../types"

type Row = { element: HTMLElement; y: number; height: number }
type Snapshot = { ids: Set<string>; rows: Map<string, Row>; filter: string; top: number; screen: number }

type Pose = { x: number; y: number; opacity: number }
type Track = { animation: Animation; from: Pose; to: Pose; copy?: HTMLElement }
type Tracks = Map<string, Track>
const origin = { x: 0, y: 0, opacity: 1 }
const frame = ({ x, y, opacity }: Pose) => ({ transform: `translate(${x}px, ${y}px)`, opacity })

function stop(tracks: Tracks) {
  for (const { animation, copy } of tracks.values()) {
    animation.cancel()
    copy?.remove()
  }
  tracks.clear()
}

// Sample the eased position even if React has just detached the old element.
function interrupt(tracks: Tracks, key: string) {
  const track = tracks.get(key)
  if (!track) return
  const { animation, from, to, copy } = track
  const progress = animation.effect?.getComputedTiming().progress ?? 1
  const mix = (a: number, b: number) => a + (b - a) * progress
  animation.cancel()
  copy?.remove()
  tracks.delete(key)
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), opacity: mix(from.opacity, to.opacity) }
}

function play(tracks: Tracks, key: string, element: HTMLElement, from: Pose, to: Pose, duration: number, delay = 0) {
  const copy = to.opacity === 0 ? element : undefined
  const animation = element.animate([frame(from), frame(to)], {
    duration, delay, fill: copy ? "both" : "backwards",
    easing: copy ? "cubic-bezier(.45,0,.7,1)" : "cubic-bezier(.2,.75,.25,1)",
  })
  animation.id = "session-list"
  tracks.set(key, { animation, from, to, copy })
  animation.onfinish = animation.oncancel = () => {
    if (tracks.get(key)?.animation === animation) tracks.delete(key)
    copy?.remove()
  }
}

// React already removed the interactive row. Only its inert visual copy stays
// in the clipped overlay, so it cannot receive focus or extend the scroll range.
function leave(tracks: Tracks, key: string, row: Row, layer: HTMLElement, scroller: HTMLElement) {
  const copy = row.element.cloneNode(true) as HTMLElement
  copy.removeAttribute("data-session-row")
  copy.querySelector("[data-session-select]")?.removeAttribute("data-session-select")
  const padding = getComputedStyle(scroller)
  copy.style.top = row.y + parseFloat(padding.paddingTop) + "px"
  copy.style.left = padding.paddingLeft
  copy.style.width = scroller.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight) + "px"
  layer.appendChild(copy)
  const from = interrupt(tracks, key) ?? origin
  play(tracks, key, copy, from, { ...from, x: scroller.clientWidth, opacity: 0 }, 200)
}

function transition(tracks: Tracks, previous: Snapshot, next: Snapshot, layer: HTMLElement, scroller: HTMLElement) {
  const height = scroller.clientHeight
  const inView = (row: Row) => row.y < height && row.y + row.height > 0
  let removed = false
  for (const [key, row] of previous.rows) {
    if (previous.ids.has(key) && !next.ids.has(key) && inView(row)) {
      leave(tracks, key, row, layer, scroller)
      removed = true
    }
  }
  let added = false
  for (const [key, row] of next.rows) {
    if (next.ids.has(key) && !previous.ids.has(key) && inView(row)) {
      const from = interrupt(tracks, key) ?? { x: scroller.clientWidth, y: 0, opacity: 0 }
      play(tracks, key, row.element, from, origin, 320, 65)
      added = true
    }
  }
  if (!added && !removed) return

  // A fresh date heading would otherwise paint over the previous heading.
  if (added) {
    for (const [key, row] of next.rows) {
      if (key.startsWith("group:") && !previous.rows.has(key) && inView(row)) {
        const from = interrupt(tracks, key) ?? { ...origin, opacity: 0 }
        play(tracks, key, row.element, from, origin, 160, 65)
      }
    }
  }

  // Rows (including headings) use absolute top offsets. Move only the rows
  // shared by both windows, starting at their previous viewport positions.
  for (const [key, row] of next.rows) {
    const before = previous.rows.get(key)
    if (!before || before.y === row.y || (!inView(row) && !inView(before))) continue
    const dy = before.y - row.y
    if (Math.abs(dy) > height) continue
    const start = interrupt(tracks, key) ?? origin
    play(tracks, key, row.element, { ...start, y: start.y + dy }, origin, 240, removed ? 145 : 0)
  }
}

export function useSessionListMotion(container: RefObject<HTMLDivElement | null>, sessions: Session[],
  visible: SessionListRow[], filter: string, top: number, screen: number) {
  const layer = useRef<HTMLUListElement>(null)
  const previous = useRef<Snapshot | null>(null)
  const tracks = useRef<Tracks>(new Map())
  const ids = useMemo(() => new Set(sessions.map(session => session.id)), [sessions])

  useLayoutEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const active = tracks.current
    const cancel = () => stop(active)
    reduced.addEventListener("change", cancel)
    return () => { reduced.removeEventListener("change", cancel); cancel() }
  }, [])

  useLayoutEffect(() => {
    const scroller = container.current
    const overlay = layer.current
    if (!scroller || !overlay || Math.abs(scroller.scrollTop - top) > 1) return
    const rows = new Map<string, Row>()
    const elements = scroller.querySelectorAll<HTMLElement>("[data-session-rows] > li")
    visible.forEach(({ key, offset, height }, index) => {
      const element = elements[index]
      if (element) rows.set(key, { element, y: offset - top, height })
    })
    const before = previous.current
    const next = { ids, rows, filter, top, screen }
    previous.current = next
    if (!before) return
    if (before.filter !== filter || before.screen !== screen) {
      stop(tracks.current)
      return
    }
    // Scrolling or collapsing projects changes the virtual window, not membership.
    if (before.ids === ids) {
      if (before.top !== top) stop(tracks.current)
      return
    }
    if ((!before.ids.size && ids.size > 1) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    transition(tracks.current, before, next, overlay, scroller)
  }, [container, visible, ids, filter, top, screen])
  return layer
}
