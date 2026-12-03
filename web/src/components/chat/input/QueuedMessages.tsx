import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SchemaRpcMethodMap } from '@eden/api'
import { observeSessionEvents, rpcRequest, subscribeSessionChannelStatus } from '../../../lib/rpc-transport'

type QueueSnapshot = SchemaRpcMethodMap['turn.queue.list']['result']

const queueChanges = new Set([
  'input.queued', 'turn.started', 'turn.completed', 'input.cancelled', 'input.held', 'input.interrupted',
  'input.signal.accepted', 'input.signal.consumed', 'input.signal.rejected', 'input.signal.interrupted',
])

export function QueuedMessages({ sessionId }: { sessionId: string }) {
  const [queue, setQueue] = useState<QueueSnapshot>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState<{ inputId: string; action: 'send' | 'remove' }>()
  const [error, setError] = useState<{ inputId: string; message: string }>()

  useEffect(() => {
    let disposed = false
    let revision = 0
    let waitingForTurn = false
    const refresh = () => {
      const request = ++revision
      void rpcRequest('turn.queue.list', { sessionId }).then(snapshot => {
        if (disposed || request !== revision) return
        waitingForTurn = snapshot.items.length > 0 && snapshot.activeTurnId === null
        setQueue(snapshot)
        setLoadFailed(false)
      }).catch(() => {
        if (!disposed && request === revision) setLoadFailed(true)
      })
    }
    const stopEvents = observeSessionEvents(event => {
      if (event.sessionId !== sessionId) return
      if (event.eventType === 'input.queued') waitingForTurn = true
      if (queueChanges.has(event.eventType) || (waitingForTurn && event.eventType === 'agent.message_start')) refresh()
    })
    const stopStatus = subscribeSessionChannelStatus(status => {
      if (status.sessionId !== sessionId) return
      setConnected(status.connected)
      if (status.connected) refresh()
      else revision++
    })
    refresh()
    return () => { disposed = true; stopEvents(); stopStatus() }
  }, [sessionId])

  const runAction = async (inputId: string, action: 'send' | 'remove', request: () => Promise<unknown>) => {
    if (pending) return
    setPending({ inputId, action })
    setError(undefined)
    try {
      await request()
    } catch (reason) {
      setError({ inputId, message: reason instanceof Error ? reason.message : String(reason) })
    } finally { setPending(undefined) }
  }

  const sendNow = (inputId: string) => {
    const expectedTurnId = queue?.activeTurnId
    if (expectedTurnId) return runAction(inputId, 'send', () => rpcRequest('turn.queue.send_now', { sessionId, inputId, expectedTurnId }))
  }

  const remove = (inputId: string) => runAction(inputId, 'remove', async () => {
    const { removed } = await rpcRequest('turn.queue.remove', { sessionId, inputId })
    if (!removed) throw new Error('这条消息已进入发送流程，无法从队列删除。')
    setQueue(current => current && ({ ...current, items: current.items.filter(item => item.inputId !== inputId) }))
  })

  if (!queue?.items.length) {
    return <p role="status" className="px-3 py-2 text-sm text-text-muted">
      {loadFailed ? '暂时无法读取队列' : queue ? '暂无待发消息' : '正在读取队列…'}
    </p>
  }
  return (
    <section aria-label="待发送消息" className="text-sm">
      <ol className="max-h-[22vh] divide-y divide-border overflow-y-auto">
        {queue.items.map((item, index) => (
          <li key={item.inputId} className="flex items-center gap-2 px-3 py-1.5">
            <span className="inline-flex min-w-8 shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-accent-dim px-2 py-1 text-sm font-semibold tabular-nums text-accent">
              {index + 1}
            </span>
            <span className="flex-1 truncate text-text-muted" title={item.text}>{item.text || '附件消息'}</span>
            {item.immediate && (
              <button type="button" onClick={() => void sendNow(item.inputId)}
                disabled={!connected || !queue.activeTurnId || item.scheduled || pending !== undefined}
                title="等当前工具或句子结束后发送"
                className="shrink-0 rounded-md px-2 py-1 text-accent transition-colors hover:bg-accent/10 disabled:cursor-default disabled:text-text-muted">
                {item.scheduled || (pending?.inputId === item.inputId && pending.action === 'send') ? '等待取用' : '立即发送'}
              </button>
            )}
            <button type="button" onClick={() => void remove(item.inputId)} disabled={!connected || item.scheduled || pending !== undefined}
              title={item.scheduled ? '已安排立即发送，等待当前回合取用' : '删除排队消息'} aria-label="删除排队消息"
              className="grid size-8 shrink-0 place-items-center rounded-md text-text-muted transition-colors enabled:hover:bg-danger-dim enabled:hover:text-danger disabled:opacity-40">
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </li>
        ))}
      </ol>
      {error && queue.items.some(item => item.inputId === error.inputId) && <p role="status" className="px-3 py-1.5 text-danger">{error.message}</p>}
    </section>
  )
}
