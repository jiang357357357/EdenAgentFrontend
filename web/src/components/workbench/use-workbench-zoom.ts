import { useCallback, useEffect, useState } from 'react'
import type { WorkbenchCommand } from './WorkbenchDialogs'

export type WorkbenchZoomAction = 'in' | 'out' | 'reset'

export function useWorkbenchZoom(onError: (message: string) => void) {
  const desktop = typeof window === 'undefined' ? undefined : window.edenAgentDesktop?.workbenchZoom
  const [percent, setPercent] = useState(() => desktop?.read())
  const adjust = useCallback((action: WorkbenchZoomAction) => {
    if (!desktop) return
    try { setPercent(desktop.adjust(action)) }
    catch (error) { onError(error instanceof Error ? error.message : String(error)) }
  }, [desktop, onError])

  useEffect(() => {
    if (!desktop) return
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return
      const { key, code } = event
      const action = key === '=' || key === '+' || code === 'NumpadAdd' ? 'in'
        : key === '-' || code === 'NumpadSubtract' ? 'out'
          : key === '0' || code === 'Numpad0' ? 'reset' : undefined
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      adjust(action)
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [desktop, adjust])

  const commands: WorkbenchCommand[] = desktop ? [
    { id: 'zoom.in', title: '放大界面', shortcut: 'Ctrl+=', run: () => adjust('in') },
    { id: 'zoom.out', title: '缩小界面', shortcut: 'Ctrl+-', run: () => adjust('out') },
    { id: 'zoom.reset', title: '重置界面缩放', shortcut: 'Ctrl+0', run: () => adjust('reset') },
  ] : []
  return { commands, percent, adjust }
}
