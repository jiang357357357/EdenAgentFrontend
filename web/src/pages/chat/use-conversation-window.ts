import { useState, useRef, useMemo, useEffect, useLayoutEffect } from 'react'
import { useConversationFollow } from './use-conversation-follow'
import type { MessageData } from '../../types'

const VISIBLE_CONVERSATION_TURNS = 10
const CONVERSATION_TURN_STEP = 5

type TimelineJump = { sessionId: string; messageId: string }

function conversationTurnStarts(messages: MessageData[]): number[] {
  if (messages.length === 0) return []
  const starts = messages.flatMap((message, index) => (message.role === "user" ? [index] : []))
  if (starts.length === 0) return [0]
  // Runtime/compaction records can precede the first visible user message.
  // Keep that prelude attached to the first complete conversation turn.
  starts[0] = 0
  return starts
}

function turnForMessage(starts: number[], messageIndex: number) {
  const next = starts.findIndex(start => start > messageIndex)
  return next < 0 ? starts.length - 1 : next - 1
}

export function useConversationWindow({ messages, activeSessionId, autoScrollEnabled, onHistoryBrowsingChange,
  canLoadOlder, onLoadOlderMessages }: {
  messages: MessageData[]; activeSessionId: string; autoScrollEnabled: boolean
  onHistoryBrowsingChange(value: boolean): void; canLoadOlder: boolean; onLoadOlderMessages(): Promise<void>
}) {
  const messagesScrollRef = useRef<HTMLDivElement>(null)
  const [visibleWindowStartID, setVisibleWindowStartID] = useState<string>()
  const pendingOlderWindowRef = useRef(false)
  const messageAnchorRefs = useRef(new Map<string, HTMLSpanElement>())
  const windowScrollAdjustmentRef = useRef<{ anchorID: string; viewportTop: number } | undefined>(undefined)
  const [timelineJump, setTimelineJump] = useState<TimelineJump>()
  const timelineScrollTop = useRef<number | undefined>(undefined)
  const turnStarts = useMemo(() => conversationTurnStarts(messages), [messages])
  const anchorIndex = visibleWindowStartID ? messages.findIndex(message => message.id === visibleWindowStartID) : -1
  const anchoredTurnIndex = anchorIndex < 0 ? -1 : turnForMessage(turnStarts, anchorIndex)
  const latestWindowStart = Math.max(0, turnStarts.length - VISIBLE_CONVERSATION_TURNS)
  const visibleTurnStart = anchoredTurnIndex >= 0 ? anchoredTurnIndex : latestWindowStart
  const visibleTurnEnd = Math.min(turnStarts.length, visibleTurnStart + VISIBLE_CONVERSATION_TURNS)
  const visibleMessageStart = turnStarts[visibleTurnStart] ?? 0
  const visibleMessageEnd = turnStarts[visibleTurnEnd] ?? messages.length
  const pinned = anchoredTurnIndex >= 0 || pendingOlderWindowRef.current
  const { onTextReveal, cancelReveal } = useConversationFollow(messagesScrollRef, activeSessionId, messages,
    autoScrollEnabled && !pinned)
  const previousEnabled = useRef(autoScrollEnabled)
  useLayoutEffect(() => {
    if (autoScrollEnabled && !previousEnabled.current && visibleTurnStart === latestWindowStart &&
      !timelineJump && !pendingOlderWindowRef.current) {
      setVisibleWindowStartID(undefined)
    }
    previousEnabled.current = autoScrollEnabled
  }, [autoScrollEnabled, latestWindowStart, visibleTurnStart, timelineJump])
  useEffect(() => {
    onHistoryBrowsingChange(pinned)
  }, [pinned, activeSessionId, messages.length, onHistoryBrowsingChange])

  useEffect(() => {
    setVisibleWindowStartID(undefined)
    pendingOlderWindowRef.current = false
    windowScrollAdjustmentRef.current = undefined
    setTimelineJump(undefined)
    timelineScrollTop.current = undefined
  }, [activeSessionId])

  const windowStartId = (turn: number) => {
    const index = turnStarts[turn]
    const first = messages[index]
    // The first loaded page can start with the reply from a partially loaded turn.
    if (index !== 0 || first?.role === 'user') return first?.id
    const firstPrompt = messages.find(message => message.role === 'user')
    return firstPrompt?.id ?? first?.id
  }

  const pinConversationWindow = () => {
    setVisibleWindowStartID(windowStartId(visibleTurnStart))
    onHistoryBrowsingChange(true)
  }

  const jumpToTurn = (messageId: string) => {
    const messageIndex = messages.findIndex(message => message.id === messageId)
    if (messageIndex < 0) return
    pendingOlderWindowRef.current = false
    windowScrollAdjustmentRef.current = undefined
    const targetTurn = turnForMessage(turnStarts, messageIndex)
    const start = Math.min(latestWindowStart, Math.max(0, targetTurn - 1))
    setVisibleWindowStartID(windowStartId(start))
    onHistoryBrowsingChange(true)
    setTimelineJump({ sessionId: activeSessionId, messageId })
  }

  useLayoutEffect(() => {
    const element = messagesScrollRef.current
    if (!element || timelineJump?.sessionId !== activeSessionId) return
    const anchor = messageAnchorRefs.current.get(timelineJump.messageId)
    if (!anchor) { setTimelineJump(undefined); return }
    element.scrollTop += anchor.getBoundingClientRect().top - element.getBoundingClientRect().top - 16
    timelineScrollTop.current = element.scrollTop
  }, [timelineJump, activeSessionId, messagesScrollRef])

  const ignoreTimelineScroll = (element: HTMLDivElement) => {
    const position = timelineScrollTop.current
    if (position === undefined) return false
    if (Math.abs(element.scrollTop - position) < 1) return true
    timelineScrollTop.current = undefined
    setTimelineJump(undefined)
    return false
  }

  const moveConversationWindow = (direction: "older" | "newer") => {
    const element = messagesScrollRef.current
    if (!element || turnStarts.length === 0) return false
    const nextStart =
      direction === "older"
        ? Math.max(0, visibleTurnStart - CONVERSATION_TURN_STEP)
        : Math.min(latestWindowStart, visibleTurnStart + CONVERSATION_TURN_STEP)
    if (nextStart === visibleTurnStart) return false
    const anchorID = direction === "older" ? messages[visibleMessageStart]?.id : messages[turnStarts[nextStart]]?.id
    const anchor = anchorID ? messageAnchorRefs.current.get(anchorID) : undefined
    if (anchorID && anchor) {
      windowScrollAdjustmentRef.current = { anchorID, viewportTop: anchor.getBoundingClientRect().top }
    }
    // Loading the last page does not imply the reader reached its bottom.
    setVisibleWindowStartID(windowStartId(nextStart))
    return true
  }

  useLayoutEffect(() => {
    const adjustment = windowScrollAdjustmentRef.current
    const element = messagesScrollRef.current
    if (!adjustment || !element) return
    const anchor = messageAnchorRefs.current.get(adjustment.anchorID)
    if (anchor) {
      element.scrollTop += anchor.getBoundingClientRect().top - adjustment.viewportTop
    }
    windowScrollAdjustmentRef.current = undefined
  }, [visibleWindowStartID, messagesScrollRef])

  useEffect(() => {
    if (!pendingOlderWindowRef.current || !visibleWindowStartID) return
    if (anchoredTurnIndex <= 0) return
    pendingOlderWindowRef.current = false
    moveConversationWindow("older")
  }, [anchoredTurnIndex, messages.length, visibleWindowStartID])

  const onConversationScroll = (element: HTMLDivElement) => {
    if (!element.clientHeight || windowScrollAdjustmentRef.current || ignoreTimelineScroll(element)) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    if (visibleTurnStart === latestWindowStart && distance <= 1) {
      pendingOlderWindowRef.current = false
      if (visibleWindowStartID) setVisibleWindowStartID(undefined)
      return
    }

    // Pin even within the newest ten turns. This also keeps an incoming turn
    // from pushing the reader's first visible turn out of the rendered window.
    cancelReveal()
    if (autoScrollEnabled && !pinned) setVisibleWindowStartID(windowStartId(visibleTurnStart))
    if (element.scrollTop <= 96) {
      if (moveConversationWindow("older")) return
      if (canLoadOlder && !pendingOlderWindowRef.current) {
        pendingOlderWindowRef.current = true
        pinConversationWindow()
        void onLoadOlderMessages().catch(() => {
          // Keep the reading position but allow the next upward scroll to retry.
          if (messagesScrollRef.current === element) pendingOlderWindowRef.current = false
        })
      }
    } else if (distance <= 96 && visibleTurnStart < latestWindowStart) {
      moveConversationWindow("newer")
    }
  }

  return { messagesScrollRef, messageAnchorRefs, latestWindowStart, visibleTurnStart, visibleMessageStart,
    visibleMessageEnd, onConversationScroll, onTextReveal, pinConversationWindow, jumpToTurn,
    jumpedTurnId: timelineJump?.sessionId === activeSessionId ? timelineJump.messageId : undefined }
}
