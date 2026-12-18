import { ContextMenu } from '../feedback/ContextMenu'
import { Archive, ArchiveRestore, Pencil, Pin, PinOff, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"

interface Props {
  session: { id: string; title: string; archived?: boolean; pinned?: boolean }
  x: number; y: number; anchor: HTMLElement
  onEdit(): void
  onArchive(): Promise<void> | void
  onPin(): Promise<void> | void
  onDelete(): void
  onClose(): void
}

export function SessionContextMenu({ session, x, y, anchor, onEdit, onArchive, onPin, onDelete, onClose }: Props) {
  const live = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const action = async (run: () => Promise<void> | void) => {
    if (busy) return
    setBusy(true); setError("")
    try { await run(); if (live.current) onClose() }
    catch (reason) { if (live.current) setError(reason instanceof Error ? reason.message : "会话操作失败，请重试。") }
    finally { if (live.current) setBusy(false) }
  }
  const ArchiveIcon = session.archived ? ArchiveRestore : Archive
  const PinIcon = session.pinned ? PinOff : Pin
  return <ContextMenu label={`会话操作：${session.title}`} x={x} y={y} anchor={anchor} busy={busy} onClose={onClose}>
    <button type="button" role="menuitem" disabled={busy}
      onClick={() => void action(onPin)}><PinIcon className="h-4 w-4" />{session.pinned ? "取消置顶" : "置顶"}</button>
    <button type="button" role="menuitem" disabled={busy}
      onClick={() => { onClose(); onEdit() }}><Pencil className="h-4 w-4" />编辑</button>
    <button type="button" role="menuitem" disabled={busy}
      onClick={() => void action(onArchive)}><ArchiveIcon className="h-4 w-4" />{session.archived ? "取消归档" : "归档"}</button>
    <button type="button" role="menuitem" disabled={busy} className="text-danger"
      onClick={() => { onClose(); onDelete() }}><Trash2 className="h-4 w-4" />删除</button>
    {error && <p role="alert" className="px-3 py-2 text-xs text-danger">{error}</p>}
  </ContextMenu>
}
