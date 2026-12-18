import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, Pin, Plus, Trash2 } from "lucide-react"
import { ConfirmDialog } from "../feedback/ActionDialog"
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react"
import { sessionListLayout, visibleSessionRows, type SessionListRow, type SessionProject } from "../../lib/session-list-layout"
import { cn } from "../../lib/utils"
import type { Session } from "../../types"
import { SessionAvatar } from "./SessionAvatar"
import { SessionContextMenu } from "./SessionContextMenu"
import { useSessionListMotion } from "./use-session-list-motion"
import { useSessionProjectDrag } from "./use-session-project-drag"

type Props = {
  sessions: Session[]; activeId: string; resetKey: string
  onSelect(id: string): void
  onRename(session: { id: string; title: string }): void
  onDelete(id: string): Promise<void> | void
  onArchive(id: string, archived: boolean): Promise<void> | void
  onPin(id: string, pinned: boolean): Promise<void> | void
  projectGroups?: {
    projects: SessionProject[]; collapsed: ReadonlySet<string>; query: string; creating?: string; moving?: string
    onToggle(id: string): void
    onCreate(): void
    onNewSession(id: string): void
    onMoveSession(session: Session, projectId: string | null): void
  }
}

const projectActionClass = "flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-muted hover:bg-card hover:text-accent focus-visible:outline-accent disabled:opacity-45"
const projectDropClass = "data-[session-project-over=true]:rounded-lg data-[session-project-over=true]:bg-accent/15 data-[session-project-over=true]:ring-1 data-[session-project-over=true]:ring-inset data-[session-project-over=true]:ring-accent"

const SessionRow = memo(function SessionRow({ row, total, active, moving, onSelect, onMenu, onDragStart, onDragEnd }: {
  row: Extract<SessionListRow, { session: Session }>; total: number; active: boolean
  moving: boolean
  onDragStart?: (event: DragEvent<HTMLButtonElement>, session: Session) => void
  onDragEnd(): void
  onMenu(session: Session, x: number, y: number, anchor: HTMLElement): void
} & Pick<Props, "onSelect">) {
  const session = row.session
  return <li data-session-row={session.id} aria-posinset={row.position} aria-setsize={total}
    onContextMenu={event => { event.preventDefault(); onMenu(session, event.clientX, event.clientY,
      event.currentTarget.querySelector<HTMLButtonElement>("[data-session-select]")!) }}
    onKeyDown={event => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
      event.preventDefault()
      const anchor = event.currentTarget.querySelector<HTMLButtonElement>("[data-session-select]")!
      const rect = anchor.getBoundingClientRect()
      onMenu(session, rect.left + 16, rect.bottom, anchor)
    }}
    className={cn("absolute left-0 flex w-full items-center focus-within:z-10", session.projectId && "pl-5")}
    style={{ top: row.offset, height: row.height }}>
    <button type="button" data-session-select={session.id} onClick={() => onSelect(session.id)} title={session.title}
      draggable={!!onDragStart} aria-busy={moving || undefined}
      onDragStart={onDragStart ? event => onDragStart(event, session) : undefined} onDragEnd={onDragEnd}
      aria-label={`打开会话：${session.title}`} aria-current={active ? "page" : undefined}
      className={cn("flex min-h-11 w-full items-center gap-[0.8vw] rounded-[0.9vh] border-l-2 px-[0.75vw] py-1.5 text-left text-[1.7vh] transition-colors",
        active ? "border-accent bg-accent/8 text-text" : "border-transparent text-text-muted hover:bg-accent/5 hover:text-text")}>
      <SessionAvatar session={session} active={active} />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      {session.pinned && <span title="已置顶" aria-label="已置顶"><Pin className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" /></span>}
      <span className="shrink-0 text-[1.35vh] text-text-lighter">{session.date}</span>
    </button>
  </li>
})

export function VirtualSessionList({ sessions, activeId, resetKey, onSelect, onRename, onDelete, onArchive, onPin, projectGroups }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | undefined>(undefined)
  const [focused, setFocused] = useState<string>()
  const [deleteId, setDeleteId] = useState<string>()
  const deleteTarget = deleteId ? sessions.find(session => session.id === deleteId) : undefined
  useEffect(() => { if (deleteId && !deleteTarget) setDeleteId(undefined) }, [deleteId, deleteTarget])
  const projectDrag = useSessionProjectDrag(projectGroups?.onMoveSession, projectGroups?.moving)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; anchor: HTMLElement } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const openMenu = useCallback((session: Session, x: number, y: number, anchor: HTMLElement) => {
    setMenu({ id: session.id, x, y, anchor })
  }, [])
  const menuSession = menu ? sessions.find(session => session.id === menu.id) : undefined
  useEffect(closeMenu, [resetKey, closeMenu])
  useEffect(() => { if (menu && !menuSession) closeMenu() }, [menu, menuSession, closeMenu])
  const [viewport, setViewport] = useState({ top: 0, height: 600, screen: typeof window === "undefined" ? 800 : window.innerHeight })
  const measure = useCallback(() => {
    const element = container.current
    if (!element) return
    const next = { top: element.scrollTop, height: element.clientHeight || window.innerHeight, screen: window.innerHeight }
    setViewport(previous => previous.top === next.top && previous.height === next.height && previous.screen === next.screen ? previous : next)
  }, [])
  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener("resize", measure)
    return () => { observer.disconnect(); window.removeEventListener("resize", measure) }
  }, [measure])
  const projects = projectGroups?.projects
  const collapsed = projectGroups?.collapsed
  const query = projectGroups?.query ?? ""
  const layout = useMemo(() => sessionListLayout(sessions, viewport.screen, new Date(),
    projects && collapsed ? { projects, collapsed, query } : undefined), [sessions, viewport.screen, projects, collapsed, query])
  const top = Math.min(viewport.top, Math.max(0, layout.height - viewport.height))
  const visible = useMemo(() => {
    const rows = visibleSessionRows(layout.rows, top, viewport.height)
    for (const key of [focused, projectDrag.dragging]) {
      if (!key) continue
      const row = layout.rows.find(item => item.key === key)
      if (row && !rows.includes(row)) rows.push(row)
    }
    return rows
  }, [layout, top, viewport.height, focused, projectDrag.dragging])

  useLayoutEffect(() => {
    if (!container.current) return
    container.current.scrollTop = 0
    measure()
  }, [resetKey, measure])
  useLayoutEffect(() => {
    if (!container.current || container.current.scrollTop === top) return
    container.current.scrollTop = top
    measure()
  }, [top, measure])
  useLayoutEffect(() => {
    const row = layout.rows.find(item => item.key === activeId)
    const element = container.current
    if (!row || !element) return
    if (row.offset < element.scrollTop || row.offset + row.height > element.scrollTop + element.clientHeight) {
      element.scrollTop = row.offset
      measure()
    }
    // Selecting a different session reveals it; ordinary stream updates never move the sidebar.
  }, [activeId, measure])
  useLayoutEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    const target = container.current?.querySelector<HTMLButtonElement>(`button[data-session-select="${CSS.escape(id)}"]`)
    if (target) { pendingFocus.current = undefined; target.focus({ preventScroll: true }) }
  }, [viewport, layout])
  const exitLayer = useSessionListMotion(container, sessions, visible, resetKey, top, viewport.screen)
  const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const id = target.closest<HTMLElement>("[data-session-row]")?.dataset.sessionRow
    if (!id || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    const ordered = layout.rows.filter(item => item.session)
    const index = ordered.findIndex(item => item.key === id)
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? ordered.length - 1
      : Math.max(0, Math.min(ordered.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
    const row = ordered[nextIndex]
    if (!row || !container.current) return
    event.preventDefault()
    pendingFocus.current = row.key
    container.current.scrollTop = row.offset
    measure()
  }
  return <div className="relative min-h-0 flex-1 overflow-hidden">
    <div ref={container} data-virtual-session-list className="h-full overflow-x-hidden overflow-y-auto px-2 py-2 [overflow-anchor:none]"
      onKeyDown={moveFocus} onFocusCapture={event => setFocused((event.target as HTMLElement).closest<HTMLElement>("[data-session-row]")?.dataset.sessionRow)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(undefined) }}
      onScroll={measure}>
      {layout.rows.length ? <ul data-session-rows aria-label="会话列表" className="relative overflow-x-clip" style={{ height: layout.height }}>
        {visible.map(row => {
          if ("position" in row) return <SessionRow key={row.key} row={row} total={layout.sessionCount}
            moving={projectGroups?.moving === row.session.id} onDragStart={projectDrag.start} onDragEnd={projectDrag.end}
            active={row.session.id === activeId} onSelect={onSelect} onMenu={openMenu} />
          if ("expanded" in row && projectGroups) {
            const { id, name, path } = row.project
            const Caret = row.expanded ? ChevronDown : ChevronRight
            const Icon = row.expanded ? FolderOpen : Folder
            return <li key={row.key} {...projectDrag.target(id)}
              className={cn("absolute left-0 flex w-full items-center gap-1 rounded-lg px-1 hover:bg-card/70", projectDropClass)}
              style={{ top: row.offset, height: row.height }}>
              <button type="button" aria-expanded={row.expanded} aria-disabled={!!projectGroups.query}
                onClick={() => projectGroups.onToggle(id)} title={path}
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1 text-left text-sm text-text">
                <Caret className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                <Icon className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                <span className="truncate">{name}</span>
              </button>
              <button type="button" className={projectActionClass} aria-label={`在 ${name} 中新建会话`} title="新建项目会话"
                disabled={!!projectGroups.creating} aria-busy={projectGroups.creating === id} onClick={() => projectGroups.onNewSession(id)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          }
          if ("label" in row) {
            const sectionHeading = row.label === "项目" || row.label === "独立会话"
            const indentDate = projectGroups && !sectionHeading && row.label !== "置顶"
            return <li key={row.key} role="presentation"
              {...(row.label === "独立会话" && projectGroups ? projectDrag.target(null) : undefined)}
              className={cn("absolute left-0 flex w-full items-center justify-between px-2", projectDropClass)}
              style={{ top: row.offset, height: row.height }}>
              <h2 className={cn("font-medium text-text-muted", sectionHeading
                ? "text-[clamp(16px,1.6vh,18px)]" : "text-[clamp(12px,1.2vh,14px)]", indentDate && "ps-2")}>{row.label}</h2>
              {row.label === "项目" && projectGroups && <button type="button" className={projectActionClass}
                onClick={projectGroups.onCreate} aria-label="新建项目" title="新建项目"><FolderPlus className="h-4 w-4" /></button>}
            </li>
          }
        })}
      </ul> : <div className="px-4 py-10 text-center text-sm text-text-muted">没有匹配的会话</div>}
      {projectGroups?.query && layout.rows.every(row => !row.project && !row.session) &&
        <div className="px-4 py-4 text-center text-sm text-text-muted">没有匹配的项目或会话</div>}
      {menu && menuSession && <SessionContextMenu key={menu.id} session={menuSession} x={menu.x} y={menu.y} anchor={menu.anchor}
        onClose={closeMenu} onEdit={() => onRename({ id: menuSession.id, title: menuSession.title })}
        onArchive={() => onArchive(menuSession.id, !menuSession.archived)}
        onPin={async () => {
          const pinned = !menuSession.pinned
          await onPin(menuSession.id, pinned)
          if (pinned && !menuSession.projectId && container.current) { container.current.scrollTop = 0; measure() }
        }}
        onDelete={() => setDeleteId(menuSession.id)} />}
      {deleteTarget && <ConfirmDialog title="删除会话？" icon={Trash2} danger
        message={<><strong>“{deleteTarget.title}”</strong> 将立即从会话列表中移除。若任务仍在运行，也会请求停止。</>}
        action="删除" pendingLabel="删除中…" failureTitle="删除会话失败"
        onSubmit={() => onDelete(deleteTarget.id)} onClose={() => setDeleteId(undefined)} />}
    </div>
    <ul ref={exitLayer} aria-hidden="true" inert className="pointer-events-none absolute inset-0 z-20 overflow-hidden" />
  </div>
}
