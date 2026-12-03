import { Minus, Square, X } from 'lucide-react'
import { closeDesktopWindow, minimizeDesktopWindow, toggleMaximizeDesktopWindow } from '../../lib/desktop-window'

export function usesCustomMainTitlebar() {
  return typeof window !== 'undefined' && window.edenAgentDesktop?.customMainTitlebar === true
}

export function MainWindowControls({ floating = false }: { floating?: boolean }) {
  if (!usesCustomMainTitlebar()) return null
  return <div className="main-window-controls desktop-no-drag" data-floating={floating || undefined} role="group" aria-label="窗口操作">
    <button type="button" title="最小化" aria-label="最小化" onClick={() => void minimizeDesktopWindow()}>
      <Minus size={15} aria-hidden="true" />
    </button>
    <button type="button" title="最大化或还原" aria-label="最大化或还原" onClick={() => void toggleMaximizeDesktopWindow()}>
      <Square size={13} aria-hidden="true" />
    </button>
    <button type="button" title="关闭窗口" aria-label="关闭窗口" className="main-window-close" onClick={() => void closeDesktopWindow()}>
      <X size={15} aria-hidden="true" />
    </button>
  </div>
}
