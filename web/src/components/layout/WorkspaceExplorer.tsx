import { ChevronDown, FolderOpen, RefreshCw } from "lucide-react"
import { ContextMenu } from "../feedback/ContextMenu"
import { FileTreeFilter } from "./FileTreeControls"
import { useEffect, useMemo, useRef, useState } from "react"
import { createWorkspaceSession, getWorkspace, listWorkspaceDirectory, switchWorkspace, useDefaultWorkspace, type WorkspaceEntry } from "../../lib/agent-client"
import { openDesktopWorkspaceDirectory } from "../../lib/desktop-window"
import { useDirectoryPicker } from "../feedback/use-directory-picker"
import { getRuntimeOriginRevision } from "../../lib/runtime-origin"
import { WorkspaceExplorerStateOwner } from "./workspace-explorer-state"
import { WorkspaceFileTree } from "./WorkspaceFileTree"
import { WorkspaceNotice } from "./WorkspaceNotice"
import { createWorkspaceConversation } from "./create-workspace-conversation"

export function WorkspaceExplorer({ sessionId, projectWorkspace, visible, activePath, reveal, onSelect, onOpenFile, onWorkspaceChanged }: {
  sessionId: string
  projectWorkspace?: boolean
  visible: boolean
  activePath?: string
  reveal?: { path: string }
  onSelect?(id: string): void
  onOpenFile(entry: WorkspaceEntry): void
  onWorkspaceChanged?(id: string): void
}) {
  const [revision, setRevision] = useState(getRuntimeOriginRevision)
  const { chooseDirectory, directoryDialog } = useDirectoryPicker()
  const [, redraw] = useState(0)
  const [menu, setMenu] = useState<{ anchor: HTMLButtonElement; x: number; y: number }>()
  const [filter, setFilter] = useState("")
  const [highlight, setHighlight] = useState(reveal)
  const [filesRevision, setFilesRevision] = useState(0)
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const mounted = useRef(true)
  const selectedSession = useRef(sessionId)
  selectedSession.current = sessionId
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const callbacks = useRef({ onSelect, onWorkspaceChanged })
  callbacks.current = { onSelect, onWorkspaceChanged }
  const owner = useMemo(() => new WorkspaceExplorerStateOwner({
    revision: getRuntimeOriginRevision,
    info: () => { if (!sessionId) throw new Error("请先创建或选择会话"); return getWorkspace(sessionId) },
    list: () => { if (!sessionId) throw new Error("请先创建或选择会话"); return listWorkspaceDirectory(sessionId) },
    switch: switchWorkspace, useDefault: useDefaultWorkspace,
    selected: id => callbacks.current.onSelect?.(id), changed: () => callbacks.current.onWorkspaceChanged?.(sessionId),
  }, () => redraw(value => value + 1)), [revision, sessionId])
  const state = owner.state
  const currentOwner = useRef(owner)
  currentOwner.current = owner
  const { info } = state
  const workspacePath = info?.path ?? ""
  const workspaceName = info?.status === "unselected" ? "未选择文件夹" : info?.name || "工作区"
  useEffect(() => {
    owner.activate()
    setMenu(undefined)
    setFilter("")
    const relevant = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionID?: string; sessionId?: string }>).detail
      return Boolean(sessionId && (detail?.sessionId === sessionId || detail?.sessionID === sessionId))
    }
    const refresh = (event: Event) => {
      if (!relevant(event) || !owner.isCurrent()) return
      setMenu(undefined); setFilter(""); setHighlight(undefined)
      void owner.load()
    }
    const failed = (event: Event) => { if (relevant(event)) owner.reportError((event as CustomEvent<{ error?: string }>).detail?.error || "工作区切换失败") }
    const scopeChanged = () => {
      if (owner.isCurrent()) return
      owner.dispose()
      setMenu(undefined)
      setRevision(getRuntimeOriginRevision())
    }
    window.addEventListener("edenagent:workspace-changed", refresh)
    window.addEventListener("edenagent:workspace-switch-failed", failed)
    window.addEventListener("edenagent:account-changed", scopeChanged)
    window.addEventListener("edenagent:runtime-origin-changed", scopeChanged)
    window.addEventListener("storage", scopeChanged)
    return () => {
      owner.dispose()
      window.removeEventListener("edenagent:workspace-changed", refresh)
      window.removeEventListener("edenagent:workspace-switch-failed", failed)
      window.removeEventListener("edenagent:account-changed", scopeChanged)
      window.removeEventListener("edenagent:runtime-origin-changed", scopeChanged)
      window.removeEventListener("storage", scopeChanged)
    }
  }, [owner, sessionId])
  useEffect(() => {
    setHighlight(reveal)
    if (reveal) setFilter("")
  }, [sessionId, reveal])
  useEffect(() => {
    if (!visible) { setMenu(undefined); return }
    if (!sessionId) return
    if (owner.state.info?.status === "ready") void refreshFiles()
    else void owner.load()
  }, [visible, owner, sessionId, reveal])
  const choose = () => {
    setMenu(undefined)
    if (!sessionId || projectWorkspace) return
    void owner.choose(sessionId, () => chooseDirectory("切换工作区", workspacePath))
  }
  const createAndChoose = () => {
    if (!onSelect || creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    setMenu(undefined)
    void createWorkspaceConversation({
      current: () => ({ sessionId: selectedSession.current, revision: getRuntimeOriginRevision(), mounted: mounted.current }),
      create: createWorkspaceSession,
      selected: id => { selectedSession.current = id; callbacks.current.onSelect?.(id) },
      choose: () => chooseDirectory("为新会话选择文件夹"),
      bind: switchWorkspace,
      changed: () => { callbacks.current.onWorkspaceChanged?.(selectedSession.current); void currentOwner.current.load() },
      error: message => currentOwner.current.reportError(message),
    }).finally(() => { creatingRef.current = false; if (mounted.current) setCreating(false) })
  }
  const openDirectory = async () => {
    setMenu(undefined)
    if (!owner.isCurrent() || info?.status !== "ready") return
    try { await openDesktopWorkspaceDirectory(workspacePath) }
    catch (error) { owner.reportError(error instanceof Error ? error.message : "打开工作区失败") }
  }
  const refreshFiles = async () => {
    if (await owner.refreshFiles()) setFilesRevision(value => value + 1)
  }
  const entries = useMemo(() => [...state.entries].sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name) : a.type === "directory" ? -1 : 1), [state.entries])
  const normalizedFilter = filter.trim().toLocaleLowerCase()
  const canOpen = !!window.edenAgentDesktop && info?.status === "ready"
  const canChoose = !!sessionId && !projectWorkspace
  const ready = !state.loading && info?.status === "ready"
  return <>
    {directoryDialog}
    <div className="workbench-workspace-tree-header">
      <button type="button" className="workbench-workspace-root" title={workspacePath || workspaceName}
        aria-haspopup="menu" aria-expanded={!!menu} disabled={state.busy || !(canOpen || canChoose)}
        onClick={event => {
          const anchor = event.currentTarget
          const { left, bottom } = anchor.getBoundingClientRect()
          setMenu({ anchor, x: left, y: bottom + 4 })
        }}>
        <FolderOpen size={17} aria-hidden="true" /><span>{sessionId ? workspaceName : "工作区"}</span>
        {(canOpen || canChoose) && <ChevronDown size={14} className="ml-auto" aria-hidden="true" />}
      </button>
      {sessionId && <button className="workbench-icon" type="button" title="刷新目录树" aria-label="刷新目录树"
        disabled={state.loading || state.busy} onClick={() => ready ? void refreshFiles() : void owner.load()}>
        <RefreshCw size={15} />
      </button>}
      {menu && visible && <ContextMenu label="工作区操作" {...menu} onClose={() => setMenu(undefined)}>
        {canOpen && <button type="button" role="menuitem" onClick={() => void openDirectory()}>在系统文件管理器中打开</button>}
        {canChoose && <button type="button" role="menuitem" disabled={state.busy} onClick={choose}>切换工作区…</button>}
        {canChoose && info?.defaultPath && info.kind !== "managed" &&
          <button type="button" role="menuitem" disabled={state.busy}
            onClick={() => { setMenu(undefined); void owner.useDefault(sessionId) }}>回到默认工作区</button>}
      </ContextMenu>}
    </div>
    <FileTreeFilter value={filter} onChange={setFilter} disabled={!ready} />
    <div className="workbench-workspace-tree-list surface-scrollbars">
      {state.loading && <p role="status">正在读取工作区…</p>}
      {!state.loading && <WorkspaceNotice state={state} onRetry={() => void owner.load()} onChoose={canChoose ? choose : undefined}
        onUseDefault={canChoose ? () => void owner.useDefault(sessionId) : undefined} />}
      {!sessionId && (onSelect
        ? <button type="button" disabled={creating || state.busy} onClick={createAndChoose} className="workbench-workspace-choose text-sm">
            {creating ? "正在创建或选择…" : "新建会话并选择文件夹"}
          </button>
        : <p role="status">请先选择会话</p>)}
      {ready && !state.error && !entries.length && <p role="status">工作区为空</p>}
      {ready && entries.map(entry => <WorkspaceFileTree key={entry.path} sessionId={sessionId} entry={entry}
        onOpenFile={item => { setHighlight(undefined); onOpenFile(item) }} isCurrent={owner.isCurrent} revision={filesRevision}
        panel={{ filter: normalizedFilter, activePath, reveal: highlight }} />)}
    </div>
  </>
}
