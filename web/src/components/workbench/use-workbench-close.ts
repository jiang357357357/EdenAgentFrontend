import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { DocumentLifecycle } from './document-lifecycle'
import type { WorkbenchAction, WorkbenchTab } from './workbench-state'

export type WorkbenchCloseMode = 'all' | 'saved'

interface CloseRequest {
  store: DocumentLifecycle
  ids: string[]
  mode: WorkbenchCloseMode
  group?: string
}

interface CloseConfirmation {
  request: CloseRequest
  tab: WorkbenchTab
}

export function useWorkbenchClose({ tabs, store, dispatch, closeBrowser, notice }: {
  tabs: WorkbenchTab[]
  store: DocumentLifecycle
  dispatch(action: WorkbenchAction): void
  closeBrowser(id: string): Promise<void>
  notice(message: string): void
}) {
  const latest = useRef({ tabs, store, dispatch, closeBrowser, notice })
  latest.current = { tabs, store, dispatch, closeBrowser, notice }
  const pending = useRef<CloseRequest | undefined>(undefined)
  const [dialog, setDialog] = useState<CloseConfirmation>()
  useLayoutEffect(() => () => {
    if (pending.current?.store === store) pending.current = undefined
  }, [store])

  const cancel = useCallback(() => {
    pending.current = undefined
    setDialog(undefined)
  }, [])

  const isCurrent = (request: CloseRequest) => pending.current === request && latest.current.store === request.store
  const findTab = (request: CloseRequest, id: string) => latest.current.tabs.find(tab =>
    tab.id === id && (request.group === undefined || tab.group === request.group))

  function release(tab: WorkbenchTab, documentStore: DocumentLifecycle) {
    if (tab.kind === 'chat') documentStore.remember(tab)
    documentStore.releaseDocument(tab.id)
    latest.current.dispatch({ type: 'close', id: tab.id })
  }

  function fail(request: CloseRequest, reason: unknown) {
    if (!isCurrent(request)) return
    latest.current.notice(String(reason))
    cancel()
  }

  async function advance(request: CloseRequest) {
    const { store, mode } = request
    try {
      while (isCurrent(request)) {
        const id = request.ids.shift()
        if (id === undefined) break
        const tab = findTab(request, id)
        if (!tab) continue
        if (tab.kind === 'browser') {
          await latest.current.closeBrowser(tab.id)
          continue
        }
        if (store.isSaving(tab.id)) {
          if (mode === 'saved') continue
          throw new Error(`“${tab.title}”正在保存，请等待结果后再关闭。`)
        }
        if (store.entry(tab.id).dirty) {
          if (mode === 'saved') continue
          setDialog({ request, tab })
          return
        }
        release(tab, store)
      }
      if (isCurrent(request)) cancel()
    } catch (reason) {
      fail(request, reason)
    }
  }

  function start(ids: string[], mode: WorkbenchCloseMode, group?: string) {
    if (!ids.length || pending.current?.store === store) return
    const request = { store, ids, mode, group }
    pending.current = request
    setDialog(undefined)
    void advance(request)
  }

  function closeGroup(group: string, mode: WorkbenchCloseMode) {
    const ids = tabs.filter(tab => tab.group === group).map(tab => tab.id)
    if (mode === 'saved') {
      start(ids, mode, group)
      return
    }
    // Resolve unsaved changes before closing the other tabs in this group.
    const dirtyIds = ids.filter(id => store.entry(id).dirty)
    start([...dirtyIds, ...ids.filter(id => !store.entry(id).dirty)], mode, group)
  }

  const confirmation = dialog?.request.store === store ? dialog : undefined

  function finish(confirmation: CloseConfirmation, discard: boolean) {
    const { request } = confirmation
    if (!isCurrent(request)) return
    const tab = findTab(request, confirmation.tab.id)
    try {
      if (tab) {
        if (store.isSaving(tab.id) || (!discard && store.entry(tab.id).dirty)) {
          throw new Error(`“${tab.title}”仍有未保存的修改。`)
        }
        if (discard) store.discard(tab.id)
        release(tab, store)
      }
      setDialog(undefined)
      void advance(request)
    } catch (reason) {
      fail(request, reason)
    }
  }

  return { close: (id: string) => start([id], 'all'), closeGroup, confirmation, cancel, finish }
}
