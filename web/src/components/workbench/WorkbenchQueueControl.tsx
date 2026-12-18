import { ListOrdered } from 'lucide-react'
import { useRef, useState } from 'react'
import { ChatToolbarPopover } from '../chat/ChatToolbarPopover'
import { QueuedMessages } from '../chat/input/QueuedMessages'

export function WorkbenchQueueControl({ sessionId }: { sessionId?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  return <div ref={root}>
    <button type="button" className="workbench-command workbench-queue-button" aria-label="队列" title="队列"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <ListOrdered size={16} aria-hidden="true" /><span>队列</span>
    </button>
    {open && <ChatToolbarPopover anchor={root} label="发送队列" onClose={() => setOpen(false)}
      className="w-[28rem] max-w-[calc(100vw-1rem)]">
      {sessionId ? <QueuedMessages sessionId={sessionId} /> : <p role="status" className="px-3 py-2 text-sm text-text-muted">暂无待发消息</p>}
    </ChatToolbarPopover>}
  </div>
}
