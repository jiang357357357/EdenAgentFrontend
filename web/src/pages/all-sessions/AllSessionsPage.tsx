import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Archive, ArchiveRestore, ArrowLeft, RefreshCw, Search } from "lucide-react"
import { MessageBubble } from "../../components/chat/message/MessageBubble"
import { SessionAvatar } from "../../components/layout/SessionAvatar"
import { projectMessageEvents, type ApiMessage } from "../../lib/agent-client"
import { resolveCoreAssetUrl, type CoreAssistant } from "../../lib/auth"
import { messageGroupPosition } from "../../lib/message-grouping"
import { apiSession, rpcRequestForOrigin } from "../../lib/rpc-transport"
import { hydrateSessionMessages, initialRuntimeState, runtimeReducer } from "../../lib/session-reducer"
import { selectSessions } from "../../lib/session-selectors"
import { formatLocalDateTime } from "../../lib/time"
import type { RpcMethodMap } from "../../lib/rpc-contracts"
import { historyAssistant } from "./history-assistant"

type SessionSummary = RpcMethodMap["session.list"]["result"][number]
type Origin = "mon" | "local"

const categoryLabels = {
  all: "全部类型",
  app: "应用聊天",
  qq_private: "QQ 私聊",
  qq_group: "QQ 群聊",
  douyin_group: "抖音群聊",
  douyin_private: "抖音私聊",
  self_awake: "后台自醒",
  subagent: "子智能体",
} as const
type Category = keyof typeof categoryLabels

function categoryOf(session: SessionSummary): Exclude<Category, "all"> {
  if (session.purpose === "self_awake") return "self_awake"
  if (session.purpose === "subagent") return "subagent"

  const { environment } = session
  const context = environment && typeof environment === "object" && !Array.isArray(environment) ? environment : undefined
  const audience = context?.channelAudience
  if (session.sourceChannel === "qq") {
    const legacyGroup = audience === undefined && typeof context?.groupQq === "string" && /^\d+$/.test(context.groupQq)
    return audience === "qq_group" || legacyGroup ? "qq_group" : "qq_private"
  }
  if (session.sourceChannel === "douyin") return audience === "douyin_group" ? "douyin_group" : "douyin_private"
  return "app"
}

interface AllSessionsPageProps {
  origin: Origin
  onBack: () => void
  onArchive: (id: string, archived: boolean) => Promise<void>
  onPreviewImage?: (src: string, alt?: string) => void
  userAvatarUrl?: string | null
  userName?: string | null
  assistants?: readonly CoreAssistant[]
  refreshRequest?: number
}

export function AllSessionsPage({ origin, onBack, onArchive, onPreviewImage, userAvatarUrl, userName, assistants = [], refreshRequest = 0 }: AllSessionsPageProps) {
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<Category>("all")
  const [archiveFilter, setArchiveFilter] = useState("all")
  const [archivePending, setArchivePending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [localRefresh, setLocalRefresh] = useState(0)
  const revision = refreshRequest + localRefresh
  const [messages, setMessages] = useState<ApiMessage[]>([])
  const [messageError, setMessageError] = useState("")
  const [loadedMessageScope, setLoadedMessageScope] = useState("")
  const [olderLoading, setOlderLoading] = useState(false)
  const [before, setBefore] = useState<string | null>(null)
  const messageScopeRef = useRef("")
  const messageScope = `${origin}:${selectedId}:${revision}`
  messageScopeRef.current = messageScope
  const messagesLoading = !!selectedId && loadedMessageScope !== messageScope
  const renderedMessages = useMemo(() => {
    if (!selectedId || messagesLoading || !messages.length) return []
    const state = runtimeReducer(initialRuntimeState, hydrateSessionMessages(selectedId, { items: messages, hasMore: false }))
    return selectSessions(state)[0]?.messages ?? []
  }, [selectedId, messagesLoading, messages])

  const refresh = useCallback(() => setLocalRefresh(value => value + 1), [])

  useEffect(() => {
    let disposed = false
    setLoading(true)
    setError("")
    void rpcRequestForOrigin(origin, "session.list", { limit: 1000, includeClosed: true, includeBackground: true })
      .then(items => {
        if (disposed) return
        setSessions(items)
        setSelectedId(current => items.some(item => item.id === current) ? current : items[0]?.id ?? "")
      })
      .catch(reason => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)) })
      .finally(() => { if (!disposed) setLoading(false) })
    return () => { disposed = true }
  }, [origin, revision])

  const filtered = useMemo(() => {
    const text = query.trim().toLocaleLowerCase()
    return sessions.filter(session => (category === "all" || categoryOf(session) === category)
      && (archiveFilter === "all" || session.archived === (archiveFilter === "archived"))
      && (!text || session.title.toLocaleLowerCase().includes(text) || session.id.toLocaleLowerCase().includes(text)))
  }, [sessions, query, category, archiveFilter])
  useEffect(() => {
    if (!filtered.some(session => session.id === selectedId)) setSelectedId(filtered[0]?.id ?? "")
  }, [filtered, selectedId])
  const selected = sessions.find(session => session.id === selectedId)
  const participantsBySession = useMemo(() => new Map(sessions.map(session => [session.id, apiSession(session).participants])), [sessions])
  const participants = participantsBySession.get(selectedId) ?? []
  const applicationChat = selected?.sourceChannel === "app"
  const avatarUrl = applicationChat ? resolveCoreAssetUrl(userAvatarUrl) : undefined
  const changeArchive = async () => {
    if (!selected || archivePending) return
    const scope = messageScopeRef.current
    setArchivePending(true); setError("")
    try { await onArchive(selected.id, !selected.archived); refresh() }
    catch (reason) { if (messageScopeRef.current === scope) setError(reason instanceof Error ? reason.message : "归档操作失败。") }
    finally { setArchivePending(false) }
  }

  useEffect(() => {
    let disposed = false
    setOlderLoading(false)
    if (!selectedId) return () => { disposed = true }
    void rpcRequestForOrigin(origin, "message.list", { sessionId: selectedId, limit: 50 })
      .then(page => {
        if (disposed) return
        setMessages(projectMessageEvents(page.items))
        setBefore(page.hasMore ? page.nextCursor : null)
        setMessageError("")
        setLoadedMessageScope(messageScope)
      })
      .catch(reason => {
        if (disposed) return
        setMessages([])
        setBefore(null)
        setMessageError(reason instanceof Error ? reason.message : String(reason))
        setLoadedMessageScope(messageScope)
      })
    return () => { disposed = true }
  }, [origin, selectedId, messageScope])

  const loadOlder = async () => {
    if (!selectedId || !before || olderLoading) return
    const requestedId = selectedId
    const requestedScope = messageScopeRef.current
    setOlderLoading(true)
    setMessageError("")
    try {
      const page = await rpcRequestForOrigin(origin, "message.list", { sessionId: requestedId, before, limit: 50 })
      if (messageScopeRef.current !== requestedScope) return
      const older = projectMessageEvents(page.items)
      setMessages(current => {
        const loaded = new Set(current.map(item => item.info.id))
        return [...older.filter(item => !loaded.has(item.info.id)), ...current]
      })
      setBefore(page.hasMore ? page.nextCursor : null)
    } catch (reason) {
      if (messageScopeRef.current === requestedScope) setMessageError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (messageScopeRef.current === requestedScope) setOlderLoading(false)
    }
  }

  return <div className="theme-page flex h-screen min-h-0 bg-bg text-text">
    <aside className="flex w-[23vw] min-w-[280px] max-w-[390px] shrink-0 flex-col border-r border-border bg-card/35">
      <div className="border-b border-border px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">所有会话</h1>
          <button type="button" onClick={refresh} aria-label="刷新所有会话" title="刷新" className="rounded-lg p-2 text-text-muted hover:bg-card hover:text-text"><RefreshCw className="h-4 w-4" /></button>
        </div>
        <p className="mt-1 text-xs text-text-muted">当前世界 · 当前账号 · 已删除会话不显示</p>
        <label className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-text-muted">
          <Search className="h-4 w-4 shrink-0" />
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索标题或会话 ID" className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none" />
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <select aria-label="筛选会话类型" value={category} onChange={event => setCategory(event.target.value as Category)} className="min-w-0 w-full rounded-lg border border-border bg-bg px-2 py-2 text-sm">
            {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="筛选归档状态" value={archiveFilter} onChange={event => setArchiveFilter(event.target.value)} className="min-w-0 w-full rounded-lg border border-border bg-bg px-2 py-2 text-sm">
            <option value="all">全部归档状态</option><option value="active">未归档</option><option value="archived">已归档</option>
          </select>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2" aria-busy={loading}>
        {loading && !sessions.length && <p data-page-loading="" className="p-3 text-sm text-text-muted">正在读取会话…</p>}
        {error && <p role="alert" className="p-3 text-sm text-danger">{error}</p>}
        {!loading && !error && !filtered.length && <p className="p-3 text-sm text-text-muted">没有匹配的会话</p>}
        {filtered.map(session => <button key={session.id} type="button" onClick={() => setSelectedId(session.id)}
          className={`mb-1 flex w-full items-center gap-3 rounded-lg border-l-2 px-3 py-3 text-left hover:bg-card ${selectedId === session.id ? "border-accent bg-accent/8" : "border-transparent"}`}>
          <SessionAvatar session={{ participants: participantsBySession.get(session.id) }} active={selectedId === session.id} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{session.title || "新会话"}</span>
            {session.archived && <span className="text-xs text-text-muted">已归档</span>}
            <span className="mt-1 flex items-center gap-2 text-xs text-text-muted">
              <span>{categoryLabels[categoryOf(session)]}</span><span>·</span><span>{session.status === "closed" ? "已关闭" : "进行中"}</span>
            </span>
            <span className="mt-1 block text-xs text-text-lighter">{formatLocalDateTime(session.updatedAt)}</span>
          </span>
        </button>)}
      </div>
      <div className="min-h-9 border-t border-border px-4 py-2 text-xs text-text-muted">
        {(!loading || sessions.length > 0) && <>{filtered.length} 条{sessions.length >= 1000 ? " · 当前最多显示 1000 条" : ""}</>}
      </div>
    </aside>
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex min-h-16 items-center gap-3 border-b border-border px-6">
        <button type="button" onClick={onBack} className="rounded-lg p-2 text-text-muted hover:bg-card hover:text-text" aria-label="返回聊天"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0"><h2 className="truncate font-medium">{selected?.title || (loading ? "会话详情" : "选择会话")}</h2>
          {selected && <p className="truncate text-xs text-text-muted">{categoryLabels[categoryOf(selected)]} · {selected.archived ? "已归档 · " : ""}{selected.status === "closed" ? "已关闭" : "进行中"} · {selected.id}</p>}</div>
        {selected && <button type="button" disabled={archivePending} onClick={() => void changeArchive()}
          className="ml-auto flex shrink-0 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-card disabled:opacity-50">
          {selected.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          {archivePending ? "保存中…" : selected.archived ? "取消归档" : "归档"}</button>}
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 py-6" aria-busy={messagesLoading}>
        {!selected && !loading && <p className="text-sm text-text-muted">从左侧选择会话查看消息。</p>}
        {selected && <div className="w-full">
          {!messagesLoading && before && <button type="button" onClick={() => void loadOlder()} disabled={olderLoading} className="w-full rounded-lg border border-border px-3 py-2 text-sm text-text-muted hover:bg-card disabled:opacity-50">{olderLoading ? "正在读取…" : "加载更早消息"}</button>}
          {messagesLoading && <p data-page-loading="" className="text-sm text-text-muted">正在读取消息…</p>}
          {!messagesLoading && messageError && <p role="alert" className="text-sm text-danger">{messageError}</p>}
          {!messagesLoading && !messageError && !renderedMessages.length && <p className="text-sm text-text-muted">该会话暂无消息。</p>}
          {renderedMessages.map((message, index) => <MessageBubble
            key={message.id}
            message={message}
            groupPosition={messageGroupPosition(renderedMessages, index)}
            userAvatarUrl={avatarUrl}
            userName={applicationChat ? userName?.trim() || undefined : "用户"}
            onPreviewImage={onPreviewImage}
            {...historyAssistant(message, participants, assistants)}
            readOnly
          />)}
        </div>}
      </div>
    </main>
  </div>
}
