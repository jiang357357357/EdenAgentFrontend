import type { SchemaRpcMethodMap } from "@eden/api"
import type { Session } from "../types"

export type SessionProject = SchemaRpcMethodMap["project.list"]["result"][number]

export type SessionListRow = { key: string; offset: number; height: number } & (
  { label: string; session?: never; project?: never }
  | { project: SessionProject; expanded: boolean; session?: never }
  | { session: Session; position: number; project?: never }
)

type ProjectGroups = {
  projects: SessionProject[]
  collapsed: ReadonlySet<string>
  query: string
}

export function sessionListLayout(sessions: Session[], viewportHeight: number, now = new Date(), projectGroups?: ProjectGroups) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const groups = new Map<string, Session[]>()
  const projectSessions = new Map<string, Session[]>()
  for (const session of sessions) {
    if (projectGroups && session.projectId) {
      const group = projectSessions.get(session.projectId) ?? []
      group.push(session)
      projectSessions.set(session.projectId, group)
      continue
    }
    const updated = session.updatedAt ?? 0
    const label = session.pinned ? "置顶" : updated >= today ? "今天" : updated >= today - 86_400_000 ? "昨天"
      : updated >= today - 6 * 86_400_000 ? "本周" : "更早"
    const group = groups.get(label) ?? []
    group.push(session)
    groups.set(label, group)
  }
  // The button is at least 44 px tall, with 12 px of padding around its avatar.
  const height = Math.ceil(Math.max(44, viewportHeight * 0.042 + 12)) + 8
  const rows: SessionListRow[] = []
  let offset = 0, position = 0
  const addHeading = (label: string) => {
    rows.push({ key: `group:${label}`, label, offset, height: 32 })
    offset += 32
  }
  const addSessions = (group: Session[]) => {
    for (const session of group) {
      rows.push({ key: session.id, session, offset, height, position: ++position })
      offset += height
    }
  }
  if (projectGroups) {
    const { projects, collapsed, query } = projectGroups
    addHeading("项目")
    for (const project of projects) {
      const group = projectSessions.get(project.id) ?? []
      if (query && !group.length && !project.name.toLocaleLowerCase().includes(query)) continue
      const expanded = Boolean(query) || !collapsed.has(project.id)
      rows.push({ key: `project:${project.id}`, project, expanded, offset, height: 40 })
      offset += 40
      if (expanded) addSessions(group)
    }
    addHeading("独立会话")
  }
  for (const label of ["置顶", "今天", "昨天", "本周", "更早"]) {
    const group = groups.get(label)
    if (!group) continue
    rows.push({ key: `group:${label}`, label, offset, height: 36 })
    offset += 36
    addSessions(group)
  }
  return { rows, height: offset, sessionCount: position }
}

export function visibleSessionRows(rows: SessionListRow[], top: number, height: number, overscan = 5) {
  let low = 0, high = rows.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (rows[middle].offset + rows[middle].height <= top) low = middle + 1
    else high = middle
  }
  const start = Math.max(0, low - overscan)
  let end = low
  while (end < rows.length && rows[end].offset < top + height) end++
  return rows.slice(start, Math.min(rows.length, end + overscan))
}
