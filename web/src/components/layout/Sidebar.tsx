import { SessionTitleDialog } from "./SessionTitleDialog"
import { ProjectCreateDialog } from "./ProjectCreateDialog"
import {
  Brain,
  LogOut,
  Cable,
  FileText,
  List,
  MessageSquare,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UserRoundCheck,
  X,
} from "lucide-react"
import { useContext, useEffect, useMemo, useRef, useState } from "react"
import { ExtensionActivityContext } from "../plugin-ui/ExtensionWorkbenchContext"
import { VirtualSessionList } from "./VirtualSessionList"
import { ActivityRailButton } from "./ActivityRailButton"
import type { Session } from "../../types"
import type { useSessionProjects } from "../workbench/use-session-projects"

interface SidebarProps {
  projectControls?: ReturnType<typeof useSessionProjects>
  sessions: Session[]
  activeId: string
  onSelect: (id: string) => void
  onDelete: (id: string) => Promise<void> | void
  onRename: (id: string, title: string) => Promise<void> | void
  onArchive: (id: string, archived: boolean) => Promise<void> | void
  onPin: (id: string, pinned: boolean) => Promise<void> | void
  onNewSession: () => void
  panelOpen?: boolean
  onClosePanel?: () => void
}

interface ActivityButtonProps {
  label: string
  icon: React.ComponentType<{ className?: string }>
  active?: boolean
  onClick: () => void
}

interface ActivityRailProps {
  active?: string
  onOpenSessions: () => void
  onOpenAllSessions: () => void
  onOpenRoles: () => void
  onOpenSelfAwake: () => void
  onOpenMemo: () => void
  onOpenSkills: () => void
  onOpenConnectors: () => void
  onOpenConfiguration?: () => void
  onLogout?: () => Promise<void> | void
  logoutLabel?: string
  onOpenSettings: () => void
}

function ActivityButton({ label, icon: Icon, active, onClick }: ActivityButtonProps) {
  return <ActivityRailButton label={label} active={active} icon={<Icon />} onClick={onClick} />
}

export function ActivityRail({
  active,
  onOpenSessions,
  onOpenAllSessions,
  onOpenRoles,
  onOpenSelfAwake,
  onOpenMemo,
  onOpenSkills,
  onOpenConnectors,
  onOpenConfiguration,
  onLogout,
  logoutLabel = "退出登录",
  onOpenSettings,
}: ActivityRailProps) {
  const extensionActivity = useContext(ExtensionActivityContext)
  return (
    <nav className="workbench-activity-rail flex shrink-0 flex-col border-r border-border bg-bg/72 backdrop-blur-xl" aria-label="主导航">
      <div className="min-h-0 flex-1 overflow-y-auto pb-[0.6vh]">
        <ActivityButton label="会话" icon={MessageSquare} active={active === "sessions"} onClick={onOpenSessions} />
        <ActivityButton label="所有会话" icon={List} active={active === "allSessions"} onClick={onOpenAllSessions} />
        <ActivityButton label="值日生" icon={UserRoundCheck} active={active === "assistant-switcher"} onClick={onOpenRoles} />
        <ActivityButton label="自醒" icon={Sparkles} active={active === "selfAwake"} onClick={onOpenSelfAwake} />
        <ActivityButton label="备忘" icon={FileText} active={active === "memo"} onClick={onOpenMemo} />
        <ActivityButton label="技能" icon={Brain} active={active === "skills"} onClick={onOpenSkills} />
        <ActivityButton label="连接器" icon={Cable} active={active === "connectors"} onClick={onOpenConnectors} />
        {extensionActivity}
      </div>
      {onOpenConfiguration && <ActivityButton label="配置" icon={SlidersHorizontal} active={active === "configuration"} onClick={onOpenConfiguration} />}
      <ActivityButton label="设置" icon={Settings} active={active === "settings"} onClick={onOpenSettings} />
      {onLogout && <ActivityButton label={logoutLabel} icon={LogOut} onClick={() => { void onLogout() }} />}
    </nav>
  )
}

export function Sidebar({
  projectControls,
  sessions,
  activeId,
  onSelect,
  onDelete,
  onRename,
  onArchive,
  onPin,
  onNewSession,
  panelOpen = false,
  onClosePanel,
}: SidebarProps) {
  const sidebarRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!panelOpen || !onClosePanel) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!sidebarRef.current?.contains(target) && !target?.closest("dialog[open]")) onClosePanel()
    }
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector("dialog[open]")) onClosePanel() }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    window.addEventListener('resize', onClosePanel)
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape); window.removeEventListener('resize', onClosePanel) }
  }, [panelOpen, onClosePanel])
  const [query, setQuery] = useState("")
  const [renamingSession, setRenamingSession] = useState<{ id: string; title: string } | null>(null)
  const [creatingProject, setCreatingProject] = useState(false)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const normalized = query.trim().toLocaleLowerCase()
  const projects = projectControls?.projects
  const activeProjectId = sessions.find(session => session.id === activeId)?.projectId
  const revealProject = (id: string) => setCollapsed(current => {
    if (!current.has(id)) return current
    const next = new Set(current)
    next.delete(id)
    return next
  })
  useEffect(() => { if (activeProjectId) revealProject(activeProjectId) }, [activeId, activeProjectId])
  const filteredSessions = useMemo(() => {
    const matchingProjects = new Set(projects?.filter(project => project.name.toLocaleLowerCase().includes(normalized)).map(project => project.id))
    return sessions.filter(session => !session.archived && (!normalized || session.title.toLocaleLowerCase().includes(normalized)
      || (session.projectId && matchingProjects.has(session.projectId))))
  }, [normalized, projects, sessions])

  return (
    <aside ref={sidebarRef} data-panel-open={panelOpen} aria-label="侧边栏" className="chat-sidebar relative z-20 flex h-full w-[20vw] min-w-[280px] max-w-[360px] shrink-0 border-r border-border bg-bg/72 backdrop-blur-xl">
        <div className="chat-sidebar-content flex min-w-0 flex-1 flex-col">
          <button type="button" className="chat-sidebar-panel-close m-2 ml-auto h-8 w-8 shrink-0 items-center justify-center rounded bg-card text-text-muted" aria-label="关闭侧边栏" onClick={onClosePanel}><X className="h-4 w-4" /></button>
          <div className="flex items-center gap-2 border-b border-border p-3">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 text-text-muted focus-within:border-accent/50 focus-within:text-text">
              <Search className="h-4 w-4 shrink-0" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={projectControls ? "搜索项目或会话" : "搜索会话"}
                placeholder={projectControls ? "搜索项目或会话" : "搜索会话"}
                className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-lighter"
              />
            </label>
            <button
              type="button"
              onClick={onNewSession}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-muted transition hover:bg-card hover:text-accent"
              aria-label="新会话"
              title={projectControls ? "新建独立会话" : "新会话"}
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>

          {projectControls?.failure && <div className="flex items-start gap-2 px-3 py-2 text-xs text-danger" role="alert">
            <span className="min-w-0 flex-1 break-words">{projectControls.failure.message}</span>
            {projectControls.failure.retry && <button type="button" className="shrink-0 text-accent underline" onClick={projectControls.retry}>重试</button>}
          </div>}
          <VirtualSessionList sessions={filteredSessions} activeId={activeId} resetKey={query}
            projectGroups={projectControls && {
              projects: projectControls.projects, collapsed, query: normalized, creating: projectControls.creating,
              moving: projectControls.moving,
              onCreate: () => setCreatingProject(true),
              onToggle: id => {
                if (normalized) return
                setCollapsed(current => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })
              },
              onNewSession: id => {
                void projectControls.newSession(id).then(() => {
                  revealProject(id)
                  setQuery("")
                  onClosePanel?.()
                }, () => {})
              },
              onMoveSession: (session, projectId) => {
                void projectControls.moveSession(session, projectId).then(moved => {
                  if (!moved) return
                  if (projectId) revealProject(projectId)
                  const targetName = projects?.find(project => project.id === projectId)?.name.toLocaleLowerCase()
                  if (normalized && !session.title.toLocaleLowerCase().includes(normalized) && !targetName?.includes(normalized))
                    setQuery("")
                })
              },
            }}
            onSelect={id => { onSelect(id); onClosePanel?.() }} onRename={setRenamingSession} onDelete={onDelete} onArchive={onArchive} onPin={onPin} />
        </div>

      {renamingSession && <SessionTitleDialog key={renamingSession.id} session={renamingSession} onSave={onRename} onClose={() => setRenamingSession(null)} />}
      {creatingProject && projectControls && <ProjectCreateDialog onCreate={async (name, path) => {
        await projectControls.create(name, path)
        setQuery("")
      }} onClose={() => setCreatingProject(false)} />}
    </aside>
  )
}
