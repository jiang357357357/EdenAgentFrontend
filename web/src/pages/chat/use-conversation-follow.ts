import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { MessageData } from '../../types'

// The runtime can recreate messages and questions on every event. Only actual
// conversation content should move the viewport, including text after a tool.
export function latestConversationContent(messages: MessageData[]) {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    const stickers = message.segments?.reduce((count, part) => part.type === 'sticker' ? count + 1 : count, 0) ?? 0
    const attachments = (message.images?.length ?? 0) + (message.files?.length ?? 0) + stickers
    if (message.content || attachments || message.error) {
      return { id: message.renderKey ?? message.id, text: message.content, attachments, error: message.error?.message }
    }
  }
}

export function useConversationFollow(scrollRef: RefObject<HTMLDivElement | null>, sessionId: string,
  messages: MessageData[], following: boolean) {
  const latest = latestConversationContent(messages)
  const frame = useRef<number | undefined>(undefined)
  const toBottom = useCallback(() => {
    const element = scrollRef.current
    if (element && element.clientHeight) element.scrollTop = element.scrollHeight
  }, [scrollRef])

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!following || !element || !latest?.id) return
    if (element.clientHeight) return toBottom()
    // A workbench tab may receive a reply while its portal is hidden.
    const observer = new ResizeObserver(() => {
      if (!element.clientHeight) return
      observer.disconnect()
      toBottom()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [sessionId, following, latest?.id, latest?.text, latest?.attachments, latest?.error, scrollRef, toBottom])

  const cancelReveal = useCallback(() => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = undefined
  }, [])
  useLayoutEffect(() => cancelReveal, [sessionId, following, cancelReveal])
  // The typewriter publishes before React commits the newly visible text.
  const onTextReveal = useCallback(() => {
    if (frame.current !== undefined) return
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      toBottom()
    })
  }, [toBottom])
  return { onTextReveal: following ? onTextReveal : undefined, cancelReveal }
}
