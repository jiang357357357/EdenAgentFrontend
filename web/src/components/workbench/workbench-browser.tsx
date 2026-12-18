import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import { getStoredRuntimeOrigin } from '../../lib/runtime-origin'
import type { WorkbenchAction } from './workbench-state'
import type { WorkbenchZoomAction } from './use-workbench-zoom'

export interface BrowserTabState {
  id: string
  url: string
  title: string
  loading: boolean
  error: string
  canBack: boolean
  canForward: boolean
  shared: { sessionId: string; paused: boolean; ready: boolean } | null
}

export type BrowserEvent =
  | { type: 'open' | 'change'; tab: BrowserTabState }
  | { type: 'close'; id: string }
  | { type: 'shortcut'; id: string; action: 'focus' | 'address' | 'reload' | 'commands' | 'close' | `zoom-${WorkbenchZoomAction}` }

export interface RecentBrowserSite {
  url: string
  host: string
}

export const BrowserLinkContext = createContext<((url: string, x: number, y: number) => void) | undefined>(undefined)

export function browserCommand<T = BrowserTabState>(action: string, args = {}) {
  const desktop = window.edenAgentDesktop
  if (!desktop?.onWorkbenchBrowser) return Promise.reject(new Error('请在 EDEN 桌面端使用工作台浏览器'))
  return desktop.invoke<T>('workbench_browser', { action, ...args })
}

export function useWorkbenchBrowser({ ready, storageKey, sessionId, active, dispatch, showEditors, onCommands, onZoom, notice }: {
  ready: boolean; storageKey: string; sessionId: string; active: boolean; dispatch(action: WorkbenchAction): void
  showEditors(): void; onCommands(): void; onZoom(action: WorkbenchZoomAction): void; notice(message: string): void
}) {
  const origin = getStoredRuntimeOrigin() ?? 'mon'
  const scope = ready ? JSON.stringify([origin, storageKey]) : undefined
  const [available, setAvailable] = useState(false)
  const [tabs, setTabs] = useState<Record<string, BrowserTabState>>({})
  const [recent, setRecent] = useState<{ scope: string; sites: RecentBrowserSite[] }>()
  const [linkMenu, setLinkMenu] = useState<{ url: string; x: number; y: number }>()
  const current = useRef({ dispatch, showEditors, onCommands, onZoom, notice, scope })
  current.current = { dispatch, showEditors, onCommands, onZoom, notice, scope }
  const documents = useRef(new Map<string, { title: string; scope?: string; visited?: string }>())

  const update = useCallback((tab: BrowserTabState, open = false) => {
    const address = URL.parse(tab.url)
    const title = tab.title || address?.host || '新标签页'
    const document = { id: tab.id, kind: 'browser' as const, title }
    const previous = documents.current.get(tab.id)
    const scope = open ? current.current.scope : previous?.scope
    const entry = { title, scope, visited: previous?.visited }
    if (scope && scope === current.current.scope && address && !tab.loading && !tab.error
      && ['http:', 'https:'].includes(address.protocol) && entry.visited !== address.href) {
      entry.visited = address.href
      const site = { url: address.origin, host: address.host }
      setRecent(previous => ({
        scope,
        sites: [site, ...(previous?.scope === scope ? previous.sites.filter(item => item.host !== site.host) : [])].slice(0, 6),
      }))
    }
    documents.current.set(tab.id, entry)
    setTabs(previous => ({ ...previous, [tab.id]: tab }))
    if (open) {
      current.current.showEditors()
      current.current.dispatch({ type: 'open', document })
    } else if (previous?.title !== title) {
      current.current.dispatch({ type: 'replace', id: tab.id, document })
    }
  }, [])

  const close = useCallback(async (id: string) => {
    await browserCommand<null>('close', { id })
    documents.current.delete(id)
    current.current.dispatch({ type: 'close', id })
  }, [])

  useEffect(() => window.edenAgentDesktop?.onWorkbenchBrowser?.(event => {
    if (event.type === 'open' || event.type === 'change') {
      update(event.tab, event.type === 'open')
    } else if (event.type === 'close') {
      documents.current.delete(event.id)
      setTabs(previous => {
        if (!previous[event.id]) return previous
        const next = { ...previous }
        delete next[event.id]
        return next
      })
      current.current.dispatch({ type: 'close', id: event.id })
    } else if (event.type === 'shortcut') {
      if (event.action === 'focus') current.current.dispatch({ type: 'select', id: event.id })
      else if (event.action === 'commands') current.current.onCommands()
      else if (event.action === 'close') void close(event.id).catch(error => current.current.notice(error.message))
      else if (event.action === 'zoom-in') current.current.onZoom('in')
      else if (event.action === 'zoom-out') current.current.onZoom('out')
      else if (event.action === 'zoom-reset') current.current.onZoom('reset')
    }
  }), [close, update])

  useEffect(() => {
    let mounted = true
    if (!ready || !window.edenAgentDesktop?.onWorkbenchBrowser) {
      setAvailable(false)
      return
    }
    void browserCommand<{ available: boolean }>('scope', { origin, sessionId, active }).then(result => {
      if (mounted) setAvailable(result.available)
    }, () => { if (mounted) setAvailable(false) })
    return () => { mounted = false }
  }, [active, origin, ready, sessionId, storageKey])

  const open = useCallback(async (url?: string) => {
    const scope = current.current.scope
    const tab = await browserCommand('open', { url })
    if (current.current.scope === scope) update(tab, true)
  }, [update])
  const openLinkMenu = useCallback((url: string, x: number, y: number) => setLinkMenu({ url, x, y }), [])
  return { available: available && ready, tabs, recent: recent && recent.scope === scope ? recent.sites : [], close, open,
    linkMenu, openLinkMenu, closeLinkMenu: () => setLinkMenu(undefined) }
}
