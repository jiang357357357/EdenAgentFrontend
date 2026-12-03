import { ListOrdered } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ChatToolbarPopover } from '../chat/ChatToolbarPopover'
import { QueuedMessages } from '../chat/input/QueuedMessages'

export function WorkbenchQueueControl({ sessionId }: { sessionId?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus()
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  return <div ref={root}>
    <button ref={trigger} type="button" className="workbench-command workbench-queue-button" aria-label="队列" title="队列"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <ListOrdered size={16} aria-hidden="true" /><span>队列</span>
    </button>
    {open && <ChatToolbarPopover anchor={root} label="发送队列" onClose={() => setOpen(false)}
      className="w-[28rem] max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-card text-text shadow-xl">
      {sessionId ? <QueuedMessages sessionId={sessionId} /> : <p role="status" className="px-3 py-2 text-sm text-text-muted">暂无待发消息</p>}
    </ChatToolbarPopover>}
  </div>
}
