import { ArrowUp, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { isCompactionMessage } from '../../lib/compaction-display'
import type { MessageData } from '../../types'
import './conversation-timeline.css'

interface Turn {
  id: string
  prompt: string
  reply?: string
}

function excerpt(text: string, multiline = false) {
  const source = text.trimStart()
  const sample = source.slice(0, 240)
  const beginning = multiline ? sample.replace(/\s*[\r\n]+\s*/g, '\n') : sample.replace(/\s+/g, ' ')
  return beginning.trimEnd() + (source.length > sample.length ? '…' : '')
}

function timelineTurns(messages: MessageData[]) {
  const turns: Turn[] = []
  let turn: Turn | undefined
  for (const message of messages) {
    if (message.kind === 'slash-command' || isCompactionMessage(message.id)) continue
    if (message.role === 'user') {
      const attachmentOnly = Boolean(message.images?.length || message.files?.length)
      turn = { id: message.id, prompt: excerpt(message.content) || (attachmentOnly ? '附件消息' : '用户消息') }
      turns.push(turn)
    } else if (turn && !turn.reply) {
      const firstText = message.segments?.find(segment => segment.type === 'text' && segment.content.trim())
      turn.reply = excerpt(firstText?.type === 'text' ? firstText.content : message.content, true) || undefined
    }
  }
  return turns
}

interface Props {
  messages: MessageData[]
  scrollRef: RefObject<HTMLDivElement | null>
  anchors: RefObject<Map<string, HTMLSpanElement>>
  jumpedTurnId?: string
  hasOlder: boolean
  loadingOlder: boolean
  onLoadOlder: () => Promise<void>
  onJump: (id: string) => void
}

export function ConversationTimeline({ messages, scrollRef, anchors, jumpedTurnId, hasOlder, loadingOlder, onLoadOlder, onJump }: Props) {
  const turns = useMemo(() => timelineTurns(messages), [messages])
  const [readingId, setReadingId] = useState<string>()
  const [hovered, setHovered] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const [loadFailed, setLoadFailed] = useState(false)
  const loading = useRef(false)
  const navigation = useRef<HTMLElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const previewCard = useRef<HTMLDivElement>(null)
  const markers = useRef(new Map<string, HTMLButtonElement>())
  const previewId = useId()
  const preview = hovered ?? focused
  const previewIndex = preview ? turns.findIndex(turn => turn.id === preview) : -1
  const previewTurn = turns[previewIndex]
  const previewTurnId = previewTurn?.id
  const currentId = jumpedTurnId ?? readingId
  const tabStop = focused ?? currentId ?? turns[0]?.id

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const visible = turns.filter(turn => anchors.current.has(turn.id))
        const edge = scroller.getBoundingClientRect().top + Math.min(64, scroller.clientHeight / 4)
        const bottom = scroller.scrollHeight > scroller.clientHeight &&
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 1
        let current = bottom ? visible.at(-1) : visible[0]
        if (!bottom) {
          for (const turn of visible) {
            const anchor = anchors.current.get(turn.id)
            if (!anchor || anchor.getBoundingClientRect().top > edge) break
            current = turn
          }
        }
        setReadingId(current?.id)
      })
    }
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    const resize = new ResizeObserver(update)
    resize.observe(scroller)
    if (scroller.firstElementChild) resize.observe(scroller.firstElementChild)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      scroller.removeEventListener('scroll', update)
    }
  }, [turns, anchors, scrollRef, jumpedTurnId])

  useLayoutEffect(() => {
    const list = track.current
    const marker = currentId ? markers.current.get(currentId) : undefined
    if (!list || !marker || navigation.current?.matches(':hover, :focus-within')) return
    const view = list.getBoundingClientRect()
    const row = marker.getBoundingClientRect()
    if (row.top < view.top) list.scrollTop += row.top - view.top
    if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom
  }, [currentId, turns])

  useLayoutEffect(() => {
    const panel = navigation.current
    const list = track.current
    const marker = previewTurnId ? markers.current.get(previewTurnId) : undefined
    const card = previewCard.current
    if (!panel || !list || !marker || !card) return
    const place = () => {
      const area = panel.getBoundingClientRect()
      const viewport = list.getBoundingClientRect()
      const tick = marker.getBoundingClientRect()
      const center = tick.top + tick.height / 2
      card.style.visibility = center < viewport.top || center > viewport.bottom ? 'hidden' : ''
      const height = card.getBoundingClientRect().height
      const top = center - area.top - height / 2
      card.style.top = Math.max(8, Math.min(top, area.height - height - 8)) + 'px'
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(panel)
    resize.observe(list)
    resize.observe(card)
    list.addEventListener('scroll', place, { passive: true })
    return () => {
      resize.disconnect()
      list.removeEventListener('scroll', place)
    }
  }, [previewTurnId])

  const navigateMarkers = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: turns.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    setHovered(undefined)
    const turn = turns[Math.min(turns.length - 1, Math.max(0, target))]
    markers.current.get(turn.id)?.focus()
  }

  const loadEarlier = async () => {
    if (loading.current || loadingOlder) return
    loading.current = true
    setLoadFailed(false)
    try {
      await onLoadOlder()
      if (track.current) track.current.scrollTop = 0
    } catch {
      setLoadFailed(true)
    } finally {
      loading.current = false
    }
  }

  if (turns.length === 0 && !hasOlder) return null
  return (
    <nav ref={navigation} className="conversation-timeline" aria-label="会话时间轴" aria-busy={loadingOlder}
      onPointerOut={event => {
        const next = event.relatedTarget
        if (next instanceof Node && (track.current?.contains(next) || previewCard.current?.contains(next))) return
        setHovered(undefined)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && preview) {
          event.stopPropagation()
          setHovered(undefined)
          setFocused(undefined)
        }
      }}>
      {hasOlder && <button type="button" className="conversation-timeline-control"
        aria-label={loadingOlder ? '正在加载更早消息' : '加载更早消息'}
        title={loadingOlder ? '正在加载更早消息' : '加载更早消息'}
        disabled={loadingOlder} onClick={() => void loadEarlier()}>
        {loadingOlder ? <LoaderCircle size={13} className="motion-safe:animate-spin" /> : <ArrowUp size={13} />}
      </button>}
      <div className="conversation-timeline-track" ref={track} onScroll={() => setHovered(undefined)}>
        {turns.map((turn, index) => (
          <button key={turn.id} type="button" className="conversation-timeline-marker"
            ref={element => { if (element) markers.current.set(turn.id, element); else markers.current.delete(turn.id) }}
            tabIndex={turn.id === tabStop ? 0 : -1}
            aria-label={turn.prompt}
            aria-current={turn.id === currentId ? 'location' : undefined}
            aria-describedby={turn.id === previewTurnId ? previewId : undefined}
            data-distance={previewIndex < 0 ? undefined : Math.min(4, Math.abs(index - previewIndex))}
            onPointerEnter={event => {
              if (event.pointerType !== 'touch') setHovered(turn.id)
            }}
            onFocus={event => {
              if (event.currentTarget.matches(':focus-visible')) setFocused(turn.id)
            }}
            onBlur={() => setFocused(undefined)}
            onKeyDown={event => navigateMarkers(event, index)}
            onClick={() => onJump(turn.id)}
          />
        ))}
      </div>
      {previewTurn && (
        <div ref={previewCard} id={previewId} role="tooltip" className="conversation-timeline-preview">
          <strong>{previewTurn.prompt}</strong>
          {previewTurn.reply && <p>{previewTurn.reply}</p>}
        </div>
      )}
      {hasOlder && loadFailed && !previewTurn && <div role="status" className="conversation-timeline-preview" style={{ top: 0 }}>
        加载更早消息失败，请重试。
      </div>}
    </nav>
  )
}
