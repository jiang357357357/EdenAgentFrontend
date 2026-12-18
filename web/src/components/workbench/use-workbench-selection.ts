import { useEffect, useRef } from 'react'

const textRegion = '[data-workbench-text-scope], .workbench-surface, .workbench-panel-region, .workbench-application-page, [data-plugin-full-page]'
const selectionBoundary = textRegion + ', .chat-main, [data-workbench-message]'

function selectionRegion(node: Node) {
  const element = node instanceof Element ? node : node.parentElement
  const region = element?.closest(selectionBoundary)
  return region?.matches(textRegion) ? region : undefined
}

interface SelectionPosition {
  anchor: Node
  anchorOffset: number
  focus: Node
  focusOffset: number
}

export function useWorkbenchSelection() {
  const shell = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const workbench = shell.current
    if (!workbench) return
    const document = workbench.ownerDocument
    let lastLocal: SelectionPosition | undefined
    const constrain = () => {
      const selection = document.getSelection()
      const anchor = selection?.anchorNode
      const focus = selection?.focusNode
      if (!selection || selection.isCollapsed || !anchor || !focus || !workbench.contains(anchor)) {
        lastLocal = undefined
        return
      }

      const region = selectionRegion(anchor)
      if (!region || !workbench.contains(region)) {
        selection.collapse(anchor, selection.anchorOffset)
        return
      }
      if (selectionRegion(focus) === region) {
        lastLocal = { anchor, anchorOffset: selection.anchorOffset, focus, focusOffset: selection.focusOffset }
        return
      }

      // Keep the last local endpoint when the pointer leaves the selected text region.
      if (lastLocal?.anchor === anchor && lastLocal.anchorOffset === selection.anchorOffset &&
          selectionRegion(lastLocal.focus) === region) {
        const node = lastLocal.focus
        const length = node instanceof CharacterData ? node.length : node.childNodes.length
        selection.extend(node, Math.min(lastLocal.focusOffset, length))
      } else {
        selection.collapse(anchor, selection.anchorOffset)
      }
    }
    document.addEventListener('selectionchange', constrain)
    return () => document.removeEventListener('selectionchange', constrain)
  }, [])
  return shell
}
