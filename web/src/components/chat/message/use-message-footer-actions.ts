import { useEffect, useRef, useState } from "react"
import { copyReplyText } from "../../../lib/reply-copy"

export function useMessageFooterActions(text: string, onReadText?: () => Promise<string>) {
  const [copied, setCopied] = useState(false)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState("")
  const [confirming, setConfirming] = useState(false)
  const copyingRef = useRef(false), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    if (copyingRef.current || !onReadText && !text.trim()) return
    copyingRef.current = true
    setCopying(true); setCopied(false); setCopyError("")
    try {
      const content = onReadText ? await onReadText() : text
      if (!content.trim()) throw new Error("这组回答没有可复制的正文。")
      if (!mounted.current) return
      await copyReplyText(content)
      if (mounted.current) setCopied(true)
    } catch (error) {
      if (mounted.current) setCopyError(error instanceof Error ? error.message : "复制失败，请重试。")
    } finally {
      copyingRef.current = false
      if (mounted.current) setCopying(false)
    }
  }

  return { copied, copying, copyError, copy, confirming,
    requestDelete: () => setConfirming(true), cancelDelete: () => setConfirming(false) }
}
