import type { ApiEvent } from "./agent-client"

type ProjectState = { projectId?: string; projectRevision?: string }

export function sessionProjectState(current: ProjectState | undefined, incoming: ProjectState): ProjectState {
  const known = current?.projectRevision
  const revision = incoming.projectRevision
  if (known !== undefined && (revision === undefined || BigInt(revision) < BigInt(known)))
    return { projectId: current?.projectId, projectRevision: known }
  return { projectId: revision === undefined ? incoming.projectId ?? current?.projectId : incoming.projectId, projectRevision: revision }
}

export function sessionProjectEvent(event: ApiEvent) {
  if (event.type !== "workspace.changed") return undefined
  const value = event.properties as { sessionID?: unknown; projectId?: unknown; projectRevision?: unknown } | undefined
  if (typeof value?.sessionID !== "string" || (value.projectId !== null && typeof value.projectId !== "string")
    || typeof value.projectRevision !== "string" || !/^\d+$/.test(value.projectRevision)) return undefined
  return { sessionID: value.sessionID, projectId: typeof value.projectId === "string" ? value.projectId : undefined,
    projectRevision: value.projectRevision }
}
