import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useWorkbench } from './use-workbench'
import { portraitDocument, type ConversationView } from './workbench-state'
import type { PluginUiLoadedView } from '../../lib/plugin-ui-runtime'
import type { WorkspaceEntry } from '../../lib/agent-client'
import { preparePluginWindow } from './plugin-windows'
import { DocumentLifecycle } from './document-lifecycle'

const defaultView = (sessionId: string): ConversationView => ({ id: 'chat:' + sessionId, sessionId })

export function useChatWorkbench({ account, sessionId, sessions, onSelectSession, onNewSession, onShowChat = () => {} }: {
  account: string; sessionId: string; sessions: { id: string; title: string }[]
  onSelectSession(id: string): void
  onNewSession(): void
  onShowChat?(): void
}) {
  const workbench = useWorkbench(account), { state, dispatch, ready, storageKey } = workbench
  const documentStore = useMemo(() => new DocumentLifecycle(storageKey), [storageKey])
  const chats = state.tabs.filter(tab => tab.kind === 'chat')
  const current = (ready ? state.conversation ?? chats[0] : undefined) ?? defaultView(sessionId)
  const observedSession = useRef(sessionId)
  const initializedScope = useRef('')
  const requestedSession = useRef<string | undefined>(undefined)
  const titleFor = (id: string) => sessions.find(session => session.id === id)?.title || '新会话'
  const documentFor = ({ id, sessionId }: ConversationView) => ({ id, sessionId, kind: 'chat' as const, title: titleFor(sessionId) })

  useEffect(() => {
    if (!ready) return
    if (initializedScope.current !== storageKey) {
      initializedScope.current = storageKey
      observedSession.current = sessionId
      requestedSession.current = undefined
      if (!state.conversation && !chats.length) {
        dispatch({ type: 'open', document: documentFor(current), background: state.tabs.length > 0 })
        return
      }
    } else if (observedSession.current !== sessionId) {
      observedSession.current = sessionId
      const requested = requestedSession.current === sessionId
      requestedSession.current = undefined
      if (!requested && current.sessionId !== sessionId) {
        dispatch({ type: 'open', document: documentFor(chats.find(tab => tab.sessionId === sessionId) ?? defaultView(sessionId)) })
        return
      }
    }
    if (current.sessionId !== sessionId && requestedSession.current !== current.sessionId) {
      requestedSession.current = current.sessionId
      if (current.sessionId) onSelectSession(current.sessionId)
      else onNewSession()
    }
  }, [ready, storageKey, sessionId, current.id, current.sessionId, dispatch])

  useEffect(() => {
    if (!ready) return
    for (const tab of chats) {
      const title = sessions.find(session => session.id === tab.sessionId)?.title
      if (title && title !== tab.title) dispatch({ type: 'replace', id: tab.id, document: { ...tab, title } })
    }
  }, [ready, sessions, state.tabs, dispatch])

  function openView(view: ConversationView) {
    dispatch({ type: 'open', document: documentFor(view) })
    onShowChat()
  }
  const showConversation = () => openView(current)
  const openSession = (id: string) => openView(chats.find(view => view.sessionId === id) ?? defaultView(id))
  const newChat = () => openView({ id: 'chat:draft:' + crypto.randomUUID(), sessionId: '' })

  const openPlugin = (view: PluginUiLoadedView, boundSessionId = sessionId) => {
    if (!ready) return
    if (view.view.slot === 'tool_card') throw new Error('工具卡片只能随绑定的工具结果显示')
    if ('renderer' in view.view && view.view.renderer === 'editor') throw new Error('文件编辑器请从匹配的文件入口打开')
    const id = 'plugin:' + view.key + ':' + (boundSessionId || 'none')
    if (view.view.slot === 'full_page') window.focus()
    if (view.view.slot === 'floating_window') preparePluginWindow(id)
    dispatch({ type: 'open', document: { id, kind: 'plugin', title: view.view.title, viewKey: view.key, sessionId: boundSessionId, slot: view.view.slot } })
    onShowChat()
  }
  const resetFiles = useCallback((scopeSessionId = sessionId) => {
    const keep = state.tabs.filter(tab => tab.kind === 'file' && tab.sessionId === scopeSessionId &&
      (documentStore.entry(tab.id).dirty || documentStore.isSaving(tab.id))).map(tab => tab.id)
    dispatch({ type: 'removeFiles', sessionId: scopeSessionId, keep })
  }, [dispatch, documentStore, sessionId, state.tabs])
  useEffect(() => {
    if (!ready) return
    const workspaceChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string; sessionID?: string }>).detail
      const id = detail?.sessionId ?? detail?.sessionID
      if (id) resetFiles(id)
    }
    window.addEventListener('edenagent:workspace-changed', workspaceChanged)
    return () => window.removeEventListener('edenagent:workspace-changed', workspaceChanged)
  }, [ready, resetFiles])

  return { ...workbench, documentStore, current, showConversation, openView, newChat, openSession, openPlugin, resetFiles,
    select(id: string) {
      const tab = state.tabs.find(item => item.id === id)
      if (tab?.kind === 'plugin' && tab.slot === 'floating_window') {
        preparePluginWindow(id)
        dispatch({ type: 'open', document: tab })
      } else dispatch({ type: 'select', id })
      onShowChat()
    },
    openFile(entry: WorkspaceEntry, group?: string, boundSessionId = current.sessionId) {
      dispatch({ type: 'open', document: { id: 'file:' + boundSessionId + ':' + entry.path, kind: 'file', title: entry.name, sessionId: boundSessionId, path: entry.path }, group })
      onShowChat()
    },
    openPortrait: () => dispatch({ type: 'open', document: portraitDocument, group: 'auxiliary' }),
    bindSession(id: string, created: string) {
      dispatch({ type: 'replace', id, document: documentFor({ id, sessionId: created }) })
    },
  }
}
