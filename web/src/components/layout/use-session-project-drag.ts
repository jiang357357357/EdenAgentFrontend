import { useCallback, useRef, useState, type DragEvent } from "react"
import type { Session } from "../../types"

const dragType = "application/x-eden-session-project"

export function useSessionProjectDrag(move?: (session: Session, projectId: string | null) => void, moving?: string) {
  const source = useRef<Session | undefined>(undefined)
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<string | null>()
  const end = useCallback(() => {
    source.current = undefined
    setDragging(undefined)
    setOver(undefined)
  }, [])
  const start = useCallback((event: DragEvent<HTMLButtonElement>, session: Session) => {
    source.current = session
    event.dataTransfer.setData(dragType, session.id)
    event.dataTransfer.effectAllowed = "move"
    setDragging(session.id)
  }, [])

  const target = (projectId: string | null) => ({
    "data-session-project-target": projectId ?? "independent",
    "data-session-project-over": over === projectId ? "true" : undefined,
    onDragOver(event: DragEvent<HTMLLIElement>) {
      const session = source.current
      if (!move || moving || !session || (session.projectId ?? null) === projectId || !event.dataTransfer.types.includes(dragType)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      setOver(projectId)
    },
    onDragLeave(event: DragEvent<HTMLLIElement>) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      setOver(current => current === projectId ? undefined : current)
    },
    onDrop(event: DragEvent<HTMLLIElement>) {
      const session = source.current
      if (!move || moving || !session || (session.projectId ?? null) === projectId || event.dataTransfer.getData(dragType) !== session.id) return
      event.preventDefault()
      end()
      move(session, projectId)
    },
  })
  return { dragging, start: move && !moving ? start : undefined, end, target }
}
