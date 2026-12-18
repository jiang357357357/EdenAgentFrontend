import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { SessionProject } from "../../lib/session-list-layout"
import { createProjectSession } from "../../lib/agent-client"
import { rpcRequestForOrigin } from "../../lib/rpc-transport"
import { getRuntimeOriginRevision } from "../../lib/runtime-origin"
import { captureParticipantIdentity } from "../../lib/session-participants"
import type { Session } from "../../types"

const scopeEvents = ["edenagent:account-changed", "edenagent:runtime-origin-changed", "storage"]
const emptyProjects: SessionProject[] = []

function subscribeScope(listener: () => void) {
  for (const event of scopeEvents) window.addEventListener(event, listener)
  return () => { for (const event of scopeEvents) window.removeEventListener(event, listener) }
}

export function useSessionProjects(defaultAssistant: number | undefined, openSession: (id: string) => void,
  moveSessionToProject: (id: string, expectedProjectId: string | null, projectId: string | null) => Promise<void>) {
  const revision = useSyncExternalStore(subscribeScope, getRuntimeOriginRevision, () => 0)
  const [snapshot, setSnapshot] = useState<{ revision: number; projects: SessionProject[] }>()
  const [failure, setFailure] = useState<{ revision: number; message: string; retry?: boolean }>()
  const [creating, setCreating] = useState<{ revision: number; projectId: string }>()
  const [moving, setMoving] = useState<{ revision: number; sessionId: string }>()
  const [reload, setReload] = useState(0)
  const active = useRef(true)
  const latestOpen = useRef(openSession)
  latestOpen.current = openSession
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  useEffect(() => {
    let disposed = false
    const identity = captureParticipantIdentity()
    setFailure(current => current?.retry ? undefined : current)
    void rpcRequestForOrigin(identity.origin, "project.list", {}).then(projects => {
      identity.assertCurrent()
      if (disposed) return
      setSnapshot(current => {
        const recent = current?.revision === revision ? current.projects : emptyProjects
        const ids = new Set(projects.map(project => project.id))
        return { revision, projects: [...recent.filter(project => !ids.has(project.id)), ...projects] }
      })
    }).catch(reason => {
      if (!disposed && getRuntimeOriginRevision() === revision)
        setFailure({ revision, message: reason instanceof Error ? reason.message : "读取项目失败", retry: true })
    })
    return () => { disposed = true }
  }, [revision, reload])

  const create = async (name: string, path: string) => {
    const identity = captureParticipantIdentity()
    const project = await rpcRequestForOrigin(identity.origin, "project.create", { name, path })
    identity.assertCurrent()
    if (active.current) setSnapshot(current => ({
      revision, projects: [project, ...(current?.revision === revision ? current.projects.filter(item => item.id !== project.id) : emptyProjects)],
    }))
  }

  const request = useRef<{ revision: number; projectId: string } | undefined>(undefined)
  const moveRequest = useRef<{ revision: number; sessionId: string } | undefined>(undefined)
  const newSession = async (projectId: string) => {
    if (request.current?.revision === revision) return
    const current = { revision, projectId }
    request.current = current
    setCreating(current)
    setFailure(value => value?.retry ? value : undefined)
    try {
      const session = await createProjectSession(projectId, defaultAssistant)
      if (active.current && revision === getRuntimeOriginRevision()) latestOpen.current(session.id)
    } catch (reason) {
      if (active.current && revision === getRuntimeOriginRevision())
        setFailure({ revision, message: reason instanceof Error ? reason.message : "新建项目会话失败" })
      throw reason
    } finally {
      if (request.current === current) {
        request.current = undefined
        if (active.current) setCreating(undefined)
      }
    }
  }

  const moveSession = async (session: Session, projectId: string | null) => {
    const previous = session.projectId ?? null
    if (moveRequest.current?.revision === revision || previous === projectId) return false
    const current = { revision, sessionId: session.id }
    moveRequest.current = current
    setMoving(current)
    setFailure(value => value?.retry ? value : undefined)
    try {
      await moveSessionToProject(session.id, previous, projectId)
      return active.current && getRuntimeOriginRevision() === revision
    } catch (reason) {
      if (active.current && getRuntimeOriginRevision() === revision)
        setFailure({ revision, message: reason instanceof Error ? reason.message : "移动会话失败" })
      return false
    } finally {
      if (moveRequest.current === current) {
        moveRequest.current = undefined
        if (active.current) setMoving(undefined)
      }
    }
  }

  return {
    revision, projects: snapshot?.revision === revision ? snapshot.projects : emptyProjects,
    failure: failure?.revision === revision ? failure : undefined,
    creating: creating?.revision === revision ? creating.projectId : undefined,
    moving: moving?.revision === revision ? moving.sessionId : undefined,
    create, newSession, moveSession, retry: () => setReload(value => value + 1),
  }
}
