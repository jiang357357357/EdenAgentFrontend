import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isApplicationPage } from './application-pages'

interface ActivationPoint { x: number; y: number }
interface PageMotion<Page> {
  from: Page
  to: Page
  phase: 'preparing' | 'revealing'
  point: ActivationPoint | null
}

const reducedMotion = '(prefers-reduced-motion: reduce)'
const preparationLimit = 160
const revealName = 'application-page-reveal'
const revealProperties = ['--page-reveal-x', '--page-reveal-y', '--page-reveal-end']

function setRevealOrigin(scope: HTMLDivElement, point: ActivationPoint | null) {
  const { left, top, width, height } = scope.getBoundingClientRect()
  const x = point ? Math.min(width, Math.max(0, point.x - left)) : width / 2
  const y = point ? Math.min(height, Math.max(0, point.y - top)) : height / 2
  // Include the feather so even the farthest corner is fully covered at handoff.
  const end = Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y))) + 22
  scope.style.setProperty('--page-reveal-x', `${x}px`)
  scope.style.setProperty('--page-reveal-y', `${y}px`)
  scope.style.setProperty('--page-reveal-end', `${end}px`)
}

export function useApplicationPageNavigation<Page extends string>(initialPage: Page) {
  const [page, setPage] = useState(initialPage)
  const [motion, setMotion] = useState<PageMotion<Page> | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const currentPage = useRef(initialPage)
  const transition = useRef<PageMotion<Page> | null>(null)
  const activation = useRef<ActivationPoint | null>(null)

  const goTo = useCallback((next: Page, nextMotion: PageMotion<Page> | null) => {
    currentPage.current = next
    transition.current = nextMotion
    setPage(next)
    setMotion(nextMotion)
  }, [])

  useEffect(() => {
    let clearActivation: number | undefined
    const remember = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return
      if (event instanceof MouseEvent && event.detail > 0) {
        activation.current = { x: event.clientX, y: event.clientY }
      } else if (event.target instanceof Element) {
        const { left, top, width, height } = event.target.getBoundingClientRect()
        activation.current = width && height ? { x: left + width / 2, y: top + height / 2 } : null
      }
      window.clearTimeout(clearActivation)
      clearActivation = window.setTimeout(() => { activation.current = null }, 0)
    }
    document.addEventListener('click', remember, true)
    document.addEventListener('keydown', remember, true)
    return () => {
      document.removeEventListener('click', remember, true)
      document.removeEventListener('keydown', remember, true)
      window.clearTimeout(clearActivation)
    }
  }, [])

  useLayoutEffect(() => {
    const scope = contentRef.current
    if (!motion || !scope) return
    const preference = window.matchMedia(reducedMotion)
    const layer = scope.querySelector<HTMLElement>(`[data-page-layer="${CSS.escape(motion.to)}"]`)
    const finish = () => {
      if (transition.current === motion) goTo(motion.to, null)
    }
    const reduce = () => { if (preference.matches) finish() }
    if (!layer || preference.matches) {
      finish()
      return
    }
    preference.addEventListener('change', reduce)

    if (motion.phase === 'revealing') {
      const ended = (event: AnimationEvent) => {
        if (event.target === layer && event.animationName === revealName) finish()
      }
      layer.addEventListener('animationend', ended)
      layer.addEventListener('animationcancel', ended)
      // Browsers can skip animation events when a window is hidden.
      const timeout = window.setTimeout(finish, 450)
      return () => {
        window.clearTimeout(timeout)
        layer.removeEventListener('animationend', ended)
        layer.removeEventListener('animationcancel', ended)
        preference.removeEventListener('change', reduce)
        for (const property of revealProperties) scope.style.removeProperty(property)
      }
    }

    let frame = 0
    let readyFrames = 0
    let hasLayout = false
    const reveal = () => {
      if (transition.current !== motion) return
      setRevealOrigin(scope, motion.point)
      goTo(motion.to, { ...motion, phase: 'revealing' })
    }
    const inspect = () => {
      if (transition.current !== motion) return
      hasLayout = layer.getClientRects().length > 0
      const waiting = Array.from(layer.querySelectorAll('[data-page-loading], [aria-busy="true"]'))
        .some(indicator => indicator.getClientRects().length > 0)
      readyFrames = hasLayout && !waiting ? readyFrames + 1 : 0
      if (readyFrames >= 2) reveal()
      else frame = requestAnimationFrame(inspect)
    }
    frame = requestAnimationFrame(inspect)
    // A slow request can finish in the page's pending layout once the reveal has started.
    const deadline = window.setTimeout(() => {
      if (hasLayout || layer.getClientRects().length) reveal()
      else finish()
    }, preparationLimit)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(deadline)
      preference.removeEventListener('change', reduce)
    }
  }, [motion, goTo])

  const navigate = useCallback((next: Page, animate = true) => {
    const current = currentPage.current
    const running = transition.current
    if (next === current && animate && running?.phase !== 'preparing') return
    contentRef.current?.querySelectorAll<HTMLElement>('[role="tooltip"][popover]').forEach(tip => tip.hidePopover?.())
    const canAnimate = animate && contentRef.current && !window.matchMedia(reducedMotion).matches &&
      (current === 'chat' || isApplicationPage(current)) && (next === 'chat' || isApplicationPage(next))
    if (!canAnimate || next === current || running?.phase === 'revealing') {
      goTo(next, null)
      return
    }
    if (running?.to === next) return
    goTo(current, { from: current, to: next, phase: 'preparing', point: activation.current })
  }, [goTo])

  return { page, navigate, contentRef, motion }
}
