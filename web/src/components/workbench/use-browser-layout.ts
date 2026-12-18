import { useLayoutEffect, type RefObject } from 'react'
import { browserCommand } from './workbench-browser'

let layoutRevision = 0
const overlaySelector = 'dialog[open], [role="dialog"][aria-modal="true"], [role="menu"], :popover-open, .workbench-tool-sidebar[data-overlay="true"]'

export function useBrowserLayout(id: string, surface: RefObject<HTMLDivElement | null>, visible: boolean, target: HTMLElement | null) {
  useLayoutEffect(() => {
    const component = surface.current
    let previous = ''
    const setBounds = (bounds: { x: number; y: number; width: number; height: number } | null) => {
      const next = JSON.stringify(bounds)
      if (previous === next) return
      previous = next
      void browserCommand<null>('layout', { id, bounds, revision: ++layoutRevision }).catch(() => {})
    }
    if (!component || !visible || !target) {
      setBounds(null)
      return
    }
    let frame = 0, dragging = false
    const measure = () => {
      const box = component.getBoundingClientRect()
      const obstructed = Array.from(document.querySelectorAll(overlaySelector)).some(overlay => {
        if (overlay.contains(component)) return false
        const rect = overlay.getBoundingClientRect()
        return rect.width && rect.height && box.left < rect.right && box.right > rect.left
          && box.top < rect.bottom && box.bottom > rect.top
      })
      setBounds(!box.width || !box.height || obstructed || dragging ? null
        : { x: box.x, y: box.y, width: box.width, height: box.height })
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const startDrag = () => { dragging = true; setBounds(null) }
    const endDrag = () => { dragging = false; schedule() }
    const resize = new ResizeObserver(schedule)
    resize.observe(component)
    resize.observe(target)
    const styles = new MutationObserver(schedule)
    styles.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['open', 'aria-hidden', 'aria-expanded', 'hidden', 'style', 'class'] })
    window.addEventListener('resize', schedule)
    document.addEventListener('scroll', schedule, true)
    document.addEventListener('toggle', schedule, true)
    window.addEventListener('dragstart', startDrag, true)
    window.addEventListener('dragend', endDrag, true)
    window.addEventListener('drop', endDrag, true)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      styles.disconnect()
      window.removeEventListener('resize', schedule)
      document.removeEventListener('scroll', schedule, true)
      document.removeEventListener('toggle', schedule, true)
      window.removeEventListener('dragstart', startDrag, true)
      window.removeEventListener('dragend', endDrag, true)
      window.removeEventListener('drop', endDrag, true)
      setBounds(null)
    }
  }, [id, surface, target, visible])
}
