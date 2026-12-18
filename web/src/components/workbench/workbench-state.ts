import { editorGroups, parseEditorLayout, removeEditor, resizeEditor, sideEditorGroup, splitEditor, type EditorLayout } from './editor-layout.ts'
import { applicationPageTitles } from './application-pages.ts'
import type { SharedFileTarget } from '../../lib/shared-workspace-client.ts'
import { canPlaceDocument, fixedPluginGroup, pluginSlots, type PluginSlot } from './plugin-placement.ts'
export type EditorGroup = string
export type WorkbenchDocument =
  | ({ kind: 'chat' } & ConversationDraft)
  | { id: string; kind: 'file'; title: string; sessionId: string; path: string }
  | ({ id: string; kind: 'shared-file'; title: string } & SharedFileTarget)
  | { id: string; kind: 'plugin'; title: string; viewKey: string; sessionId?: string; slot?: PluginSlot }
  | { id: string; kind: 'page'; title: string; page: string; sessionId?: string }
  | { id: string; kind: 'browser'; title: string; sessionId?: undefined }
  | { id: string; kind: 'start'; title: string; sessionId?: undefined }
  | { id: string; kind: 'workspace'; title: string; sessionId: string }
export type WorkbenchTab = WorkbenchDocument & { group: EditorGroup; pinned?: boolean }
const editorDocumentKinds: readonly string[] = ['chat', 'file', 'shared-file', 'plugin', 'page', 'browser', 'start', 'workspace']
export type RecentWorkspaceFile = Pick<Extract<WorkbenchDocument, { kind: 'file' }>, 'path' | 'title' | 'sessionId'>
export const startTitle = '新标签页'
export { sideEditorGroup } from './editor-layout.ts'
const sideEditorSplit = 'side-editor-split'
export type ConversationView = { id: string; sessionId: string }
export type ConversationDraft = ConversationView & { title: string }
type ColumnKind = 'chat' | 'file' | 'browser'
type ColumnGroups = Record<ColumnKind, EditorGroup>
const columnKinds = ['chat', 'file', 'browser'] as const
export const portraitDocument = { id: 'page:character', kind: 'page', page: 'character', title: '角色栏' } as const
export interface WorkbenchState {
  version: 3; tabs: WorkbenchTab[]; layout: EditorLayout; nextGroup: number
  columnGroups?: ColumnGroups
  sideEditor?: { open: boolean; ratio: number }
  conversation?: ConversationView
  recentFiles?: RecentWorkspaceFile[]
  active: Record<string, string | null>; focused: EditorGroup
  sidebarWidth: number; sidebarOpen: boolean; sideWidth: number; sideOpen: boolean
  bottomHeight: number; bottomOpen: boolean; panelWidth: number; panelPosition: 'bottom' | 'top' | 'left' | 'right'
}
export const initialWorkbench = (): WorkbenchState => ({ version: 3, tabs: [], layout: { type: 'group', id: 'main' }, nextGroup: 1,
  active: { main: null, auxiliary: null, panel: null, application: null, floating: null }, focused: 'main', sidebarWidth: 280, sidebarOpen: true,
  sideWidth: 420, sideOpen: true, bottomHeight: 230, bottomOpen: false, panelWidth: 380, panelPosition: 'bottom' })
const bounded = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
export const pageTitles: Record<string, string> = { ...applicationPageTitles, character: portraitDocument.title }
function parseTab(value: unknown): WorkbenchTab | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || item.id.length > 4096 || typeof item.title !== 'string' || item.title.length > 512 || typeof item.group !== 'string') return null
  const base = { id: item.id, title: item.title, group: item.group, ...(item.pinned === true ? { pinned: true } : {}) }
  const sessionId = typeof item.sessionId === 'string' && item.sessionId.length < 256 ? item.sessionId : undefined
  if (item.kind === 'chat' && sessionId !== undefined) return { ...base, kind: 'chat', sessionId }
  if (item.kind === 'file' && sessionId && typeof item.path === 'string' && item.path.length < 4096) return { ...base, kind: 'file', sessionId, path: item.path }
  if (item.kind === 'plugin' && typeof item.viewKey === 'string' && item.viewKey.length < 4096) {
    if(item.slot!==undefined&&!pluginSlots.includes(item.slot as PluginSlot))return null
    return { ...base, kind: 'plugin', viewKey: item.viewKey, ...(item.slot===undefined?{}:{slot:item.slot as PluginSlot}), ...(sessionId===undefined?{}:{sessionId}) }
  }
  if (item.kind === 'page' && item.page === 'character') return { ...base, kind: 'page', page: item.page, ...(sessionId===undefined?{}:{sessionId}) }
  if (item.kind === 'start') return { ...base, kind: 'start', title: startTitle }
  if (item.kind === 'workspace' && sessionId !== undefined) return { ...base, kind: 'workspace', title: '文件', sessionId }
  return null
}

function rememberFile(state: WorkbenchState, document: WorkbenchDocument) {
  if (document.kind !== 'file') return {}
  const { path, title, sessionId } = document
  return { recentFiles: [{ path, title, sessionId }, ...(state.recentFiles ?? []).filter(file =>
    file.path !== path || file.sessionId !== sessionId)].slice(0, 16) }
}

function parseRecentFiles(value: unknown): RecentWorkspaceFile[] | undefined {
  if (!Array.isArray(value)) return
  return value.slice(0, 16).filter((item): item is RecentWorkspaceFile => item &&
    typeof item.sessionId === 'string' && item.sessionId.length < 256 && typeof item.path === 'string' && item.path.length < 4096 &&
    typeof item.title === 'string' && item.title.length <= 512).map(({ path, title, sessionId }) => ({ path, title, sessionId }))
}
export function parseConversationDraft(value: unknown): ConversationDraft | undefined {
  if (!value || typeof value !== 'object') return
  const { id, sessionId, title } = value as Record<string, unknown>
  if (typeof id === 'string' && id && id.length <= 4096 && typeof sessionId === 'string' && sessionId.length < 256)
    return { id, sessionId, title: typeof title === 'string' ? title.slice(0, 512) : '新会话' }
}

export function legacyConversationDrafts(value: unknown): ConversationDraft[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 256).flatMap(tab => {
    const draft = tab?.kind === 'chat' && parseConversationDraft(tab)
    return draft ? [draft] : []
  })
}

function repair(state: WorkbenchState): WorkbenchState {
  const editor=editorGroups(state.layout), tools=['auxiliary', 'panel']
  const launchers = state.tabs.filter(tab => tab.kind === 'start')
  const selectedLauncher = launchers.find(tab => editor.includes(tab.group) && state.active[tab.group] === tab.id)
  const sideEditor = state.sideEditor ?? (launchers.length || state.tabs.some(tab => tab.group === sideEditorGroup) ? { open: Boolean(selectedLauncher), ratio: .62 } : undefined)
  const groups = [...editor, ...tools, 'application', 'floating', ...(sideEditor?[sideEditorGroup]:[])]
  const active = { ...state.active }
  if (selectedLauncher && !active[sideEditorGroup]) active[sideEditorGroup] = selectedLauncher.id
  const tabs = state.tabs.filter(tab => tab.kind !== 'page' || tab.page === 'character').map(tab => {
    const fixed=tab.kind==='start'?sideEditorGroup:tab.kind==='plugin'?fixedPluginGroup(tab.slot):undefined
    const group=fixed??(groups.includes(tab.group)&&canPlaceDocument(tab,tab.group)?tab.group:editor[0])
    const title = tab.kind === 'page' ? portraitDocument.title : tab.title
    return group===tab.group&&title===tab.title?tab:{...tab,group,title}
  })
  for (const key of Object.keys(active)) if (!groups.includes(key)) delete active[key]
  for (const group of groups) if (!tabs.some(tab => tab.group === group && tab.id === active[group])) active[group] = group==='application'||group==='floating'?null:tabs.filter(tab => tab.group === group).at(-1)?.id ?? null
  const focusable = [...editor, ...tools, ...(sideEditor?.open?[sideEditorGroup]:[])]
  const repaired = { ...state, ...(sideEditor ? { sideEditor } : {}), tabs, active,
    focused: focusable.includes(state.focused) ? state.focused : editor[0] }
  if (repaired.columnGroups && [repaired.columnGroups.chat, repaired.columnGroups.file].some(group => !editor.includes(group))) delete repaired.columnGroups
  return rememberFocusedChat(repaired)
}

function rememberFocusedChat(state: WorkbenchState): WorkbenchState {
  const tab = state.tabs.find(item => item.id === state.active[state.focused])
  if (tab?.kind !== 'chat' || (state.conversation?.id === tab.id && state.conversation.sessionId === tab.sessionId)) return state
  return { ...state, conversation: { id: tab.id, sessionId: tab.sessionId } }
}

function collapseEmptyEditorLayout(state: WorkbenchState): WorkbenchState {
  if (state.layout.type === 'group') return state
  const groups = editorGroups(state.layout)
  const occupied = new Set(state.tabs.map(tab => tab.group))
  if (!groups.some(group => occupied.has(group))) return repair({ ...state, layout: { type: 'group', id: groups[0] } })
  if (!state.sideEditor?.open) return state
  const columns = Object.values(state.columnGroups ?? {})
  let layout: EditorLayout = state.layout
  for (const group of groups) {
    if (!occupied.has(group) && !columns.includes(group)) layout = removeEditor(layout, group) ?? layout
  }
  return layout === state.layout ? state : repair({ ...state, layout })
}

function parseColumnGroups(value: unknown, layout: EditorLayout): ColumnGroups | undefined {
  if (!value || typeof value !== 'object') return
  const groups = editorGroups(layout)
  const { chat, file, browser } = value as Record<string, unknown>
  if (typeof chat === 'string' && typeof file === 'string' && typeof browser === 'string' &&
    new Set([chat, file, browser]).size === 3 && groups.includes(chat) && groups.includes(file) &&
    (browser === sideEditorGroup || groups.includes(browser))) return { chat, file, browser }
}

function columnFor(kind: WorkbenchDocument['kind'], columns?: ColumnGroups) {
  if (kind === 'shared-file') return columns?.file
  if (kind === 'chat' || kind === 'file' || kind === 'browser') return columns?.[kind]
}

function additionalGroup(groups: readonly string[], next: number): number {
  while (groups.includes('editor-' + next)) next++
  return next
}

export function displayEditorLayout(state: WorkbenchState): EditorLayout {
  if (!state.sideEditor?.open) return state.layout
  return { type: 'split', id: sideEditorSplit, axis: 'horizontal', ratio: state.sideEditor.ratio,
    children: [state.layout, { type: 'group', id: sideEditorGroup }] }
}

function revealGroup(state: WorkbenchState, group: EditorGroup): Partial<Pick<WorkbenchState, 'sideOpen' | 'bottomOpen' | 'sideEditor'>> {
  if (group === 'auxiliary') return { sideOpen: true }
  if (group === 'panel') return { bottomOpen: true }
  if (group === sideEditorGroup) return { sideEditor: { open: true, ratio: state.sideEditor?.ratio ?? .62 } }
  return {}
}

function arrangeFourColumns(state: WorkbenchState): WorkbenchState {
  const existing = editorGroups(state.layout).filter(id => id === 'main' || id.startsWith('editor-'))
  const available = [...existing]
  let nextGroup = state.nextGroup
  const choose = (kind: ColumnKind) => {
    const preferred = state.columnGroups?.[kind]
    if (preferred && available.includes(preferred)) return available.splice(available.indexOf(preferred), 1)[0]
    if (available.length) return available.shift()!
    nextGroup = additionalGroup(existing, nextGroup)
    return 'editor-' + nextGroup++
  }
  const chat = choose('chat'), file = choose('file')
  const columnGroups = { chat, file, browser: sideEditorGroup }
  // The right panel is the browser column. Only chat and files need main editor groups.
  const split = file === 'main' ? chat : file
  const layout: EditorLayout = { type: 'split', id: 'split:' + split, axis: 'horizontal', ratio: .5,
    children: [{ type: 'group', id: chat }, { type: 'group', id: file }] }
  const focusedId = state.active[state.focused]
  const previouslyVisible = new Set(Object.values(state.active))
  const active: WorkbenchState['active'] = { ...state.active, application: null, auxiliary: portraitDocument.id }
  for (const kind of columnKinds) {
    const candidates = state.tabs.filter(tab => tab.kind === kind)
    const selected = candidates.find(tab => tab.id === focusedId)
      ?? candidates.find(tab => previouslyVisible.has(tab.id)) ?? candidates.at(-1)
    active[columnGroups[kind]] = selected?.id ?? null
  }
  const tabs = state.tabs.map(tab => {
    const destination = tab.id === portraitDocument.id ? 'auxiliary' : columnFor(tab.kind, columnGroups) ?? tab.group
    return tab.group === destination ? tab : { ...tab, group: destination }
  })
  if (!tabs.some(tab => tab.id === portraitDocument.id)) tabs.push({ ...portraitDocument, group: 'auxiliary' })
  const focused = tabs.find(tab => tab.id === focusedId)?.group
  return repair({ ...state, layout, nextGroup, columnGroups, tabs, active, focused: focused ?? chat, sideOpen: true,
    sideEditor: { open: true, ratio: state.sideEditor?.ratio ?? 2 / 3 } })
}

export function serializeWorkbench(state: WorkbenchState): string {
  const tabs = state.tabs.filter(tab => tab.kind !== 'browser' && tab.kind !== 'shared-file')
  return JSON.stringify(tabs.length === state.tabs.length ? state : repair({ ...state, tabs }))
}
export function restoreWorkbench(raw: string | null): WorkbenchState {
  const fallback = initialWorkbench()
  try {
    const value = JSON.parse(raw ?? 'null')
    if (![1, 2, 3].includes(value?.version) || !Array.isArray(value.tabs)) return fallback
    const seen = new Set<string>()
    const tabs: WorkbenchTab[] = value.tabs.slice(0, 256).flatMap((value: unknown) => { const tab = parseTab(value); if (!tab || seen.has(tab.id)) return []; seen.add(tab.id); return [tab] })
    const legacy = value.version === 1
    const previousConversations = legacyConversationDrafts(value.tabs)
    const focusedConversation = previousConversations.find(tab => tab.id === value.active?.[value.focused ?? 'main'])
    const previousConversation = focusedConversation ?? previousConversations.find(tab => Object.values(value.active ?? {}).includes(tab.id))
    const savedConversation = parseConversationDraft(value.conversation)
    const conversation = savedConversation ?? previousConversation
    if (legacy) for (const tab of tabs) if (tab.group === 'side') tab.group = 'auxiliary'
    if(legacy) {
      if(previousConversation)for(const tab of tabs)if((tab.kind==='plugin'||tab.kind==='page')&&!tab.sessionId)tab.sessionId=previousConversation.sessionId
    }
    const active = legacy ? { main: value.active?.main, auxiliary: value.active?.side, panel: null } :
      value.active && typeof value.active === 'object' ? { ...value.active } : {}
    let layout = parseEditorLayout(value.layout) ?? fallback.layout
    let focused = typeof value.focused === 'string' ? legacy && value.focused === 'side' ? 'auxiliary' : value.focused : 'main'
    if (value.version === 2 && savedConversation && !tabs.some(tab => tab.kind === 'chat' && tab.id === savedConversation.id)) {
      const primary = editorGroups(layout)[0]
      if (value.columnGroups && !value.columnGroups.chat) {
        active[primary] = active[focused] ?? active[primary]
        if (editorGroups(layout).includes(focused)) focused = primary
        layout = { type: 'group', id: primary }
      }
      tabs.unshift({ ...savedConversation, title: previousConversations.find(tab => tab.id === savedConversation.id)?.title ?? savedConversation.title,
        kind: 'chat', group: primary })
      if (focused === 'conversation' || value.editorPanelOpen === false || !active[primary]) {
        active[primary] = savedConversation.id
        focused = primary
      }
    }
    const columnGroups = parseColumnGroups(value.columnGroups, layout)
    const recentFiles = parseRecentFiles(value.recentFiles)
    let sideEditor = typeof value.sideEditor?.open === 'boolean' ? { open: value.sideEditor.open, ratio: bounded(value.sideEditor.ratio, .62, .15, .85) }
      : value.version === 2 && value.editorPanelOpen === true ? { open: true, ratio: bounded(value.conversationRatio, .62, .15, .85) } : undefined
    if (columnGroups && columnGroups.browser !== sideEditorGroup) {
      // Old four-column layouts had a separate browser group. Keep it if the user put other tabs there.
      const oldBrowser = columnGroups.browser
      if (!tabs.some(tab => tab.group === oldBrowser)) {
        layout = removeEditor(layout, oldBrowser) ?? layout
        if (layout.type === 'split' && editorGroups(layout).length === 2) layout = { ...layout, ratio: .5 }
      }
      columnGroups.browser = sideEditorGroup
      sideEditor = { open: true, ratio: sideEditor?.ratio ?? 2 / 3 }
    }
    return collapseEmptyEditorLayout(repair({ ...fallback, tabs, layout, ...(columnGroups ? { columnGroups } : {}),
      ...(conversation ? { conversation: { id: conversation.id, sessionId: conversation.sessionId } } : {}),
      ...(recentFiles ? { recentFiles } : {}),
      ...(sideEditor ? { sideEditor } : {}),
      nextGroup: Math.floor(bounded(value.nextGroup, 1, 1, 100000)), active, focused,
      sidebarWidth: bounded(value.sidebarWidth, 280, 220, 440), sideWidth: bounded(value.sideWidth, 420, 260, 800),
      bottomHeight: bounded(value.bottomHeight, 230, 120, 500), panelWidth: bounded(value.panelWidth, 380, 260, 800),
      panelPosition: ['bottom', 'top', 'left', 'right'].includes(value.panelPosition) ? value.panelPosition : 'bottom',
      sidebarOpen: value.sidebarOpen !== false, sideOpen: value.sideOpen !== false, bottomOpen: value.bottomOpen === true }))
  } catch { return fallback }
}
export type WorkbenchAction =
  | { type: 'open'; document: WorkbenchDocument; group?: EditorGroup; background?: boolean }
  | { type: 'select'; id: string } | { type: 'close'; id: string } | { type: 'focus'; group: EditorGroup }
  | { type: 'move'; id: string; group: EditorGroup; before?: string; collapseEmpty?: boolean }
  | { type: 'split'; group: EditorGroup; axis: 'horizontal' | 'vertical'; id?: string; before?: boolean; collapseEmpty?: boolean }
  | { type: 'resize'; id: string; ratio: number } | { type: 'merge'; group: EditorGroup }
  | { type: 'fourColumns' }
  | { type: 'toggleSideEditor' }
  | { type: 'replace'; id: string; document: WorkbenchDocument } | { type: 'pin'; id: string }
  | { type: 'layout'; patch: Partial<Omit<WorkbenchState, 'version' | 'tabs' | 'layout' | 'active' | 'focused' | 'nextGroup' | 'columnGroups' | 'conversation' | 'sideEditor'>> }
  | { type: 'removeFiles'; sessionId: string; keep?: readonly string[] }
  | { type: 'dismissApplication' }
export function workbenchReducer(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
  if(action.type==='dismissApplication')return {...state,active:{...state.active,application:null}}
  if (action.type === 'fourColumns') return arrangeFourColumns(state)
  if (action.type === 'toggleSideEditor') {
    const open = !state.sideEditor?.open
    const next = repair({ ...state, sideEditor: { open, ratio: state.sideEditor?.ratio ?? .62 },
      focused: open ? sideEditorGroup : state.focused })
    return open ? collapseEmptyEditorLayout(next) : next
  }
  if (action.type === 'open' || action.type === 'replace') {
    if (!editorDocumentKinds.includes(action.document.kind)) return state
    if (action.document.kind === 'page' && action.document.page !== 'character') return state
  }
  if (action.type === 'layout') return { ...state, ...action.patch }
  if (action.type === 'focus') return state.focused === action.group ? state : rememberFocusedChat({ ...state, focused: action.group })
  if (action.type === 'resize') {
    if (action.id === sideEditorSplit && state.sideEditor) return { ...state, sideEditor: { ...state.sideEditor, ratio: bounded(action.ratio, state.sideEditor.ratio, .15, .85) } }
    return { ...state, layout: resizeEditor(state.layout, action.id, action.ratio) }
  }
  if (action.type === 'removeFiles') {
    const tabs = state.tabs.filter(tab => tab.kind !== 'file' || tab.sessionId !== action.sessionId || action.keep?.includes(tab.id))
    const recentFiles = state.recentFiles?.filter(file => file.sessionId !== action.sessionId)
    const next = recentFiles?.length !== state.recentFiles?.length ? { ...state, recentFiles } : state
    if (tabs.length === state.tabs.length) return next
    return collapseEmptyEditorLayout(repair({ ...next, tabs }))
  }
  if (action.type === 'close') {
    const closed = state.tabs.find(tab => tab.id === action.id)
    if (!closed) return state
    const next = repair({ ...state, tabs: state.tabs.filter(tab => tab.id !== action.id),active:{...state.active,...(state.active.application===action.id?{application:null}:{})} })
    return editorGroups(state.layout).includes(closed.group) ? collapseEmptyEditorLayout(next) : next
  }
  if (action.type === 'split') {
    const source=state.tabs.find(tab=>tab.id===action.id)
    if(action.id&&!source)return state
    if(source&&!canPlaceDocument(source,'main'))return state
    const groups = editorGroups(state.layout)
    const group = groups.includes(action.group) ? action.group : groups[0]
    const number = additionalGroup(groups, state.nextGroup)
    const next = 'editor-' + number
    const result = repair({ ...state, layout: splitEditor(state.layout, group, next, action.axis, action.before), nextGroup: number + 1, focused: next })
    return action.id ? workbenchReducer(result, { type: 'move', id: action.id, group: next, collapseEmpty: action.collapseEmpty }) : result
  }
  if (action.type === 'merge') {
    const layout = removeEditor(state.layout, action.group)
    return layout ? repair({ ...state, layout, focused: editorGroups(layout)[0] }) : state
  }
  if (action.type === 'open') {
    const current = state.tabs.find(tab => tab.id === action.document.id)
    const fixed=action.document.kind==='start'?sideEditorGroup:action.document.kind==='plugin'?fixedPluginGroup(action.document.slot):undefined
    // Commands, the launcher, link menus and desktop/agent events all open through this action.
    const destination = action.document.kind === 'browser' ? sideEditorGroup : action.group
    const target = fixed ?? current?.group ?? destination ?? columnFor(action.document.kind, state.columnGroups)
      ?? (editorGroups(state.layout).includes(state.focused) ? state.focused : editorGroups(state.layout)[0])
    const group = canPlaceDocument(action.document, target) ? target : editorGroups(state.layout)[0]
    const tab = { ...action.document, group, ...(current?.pinned ? { pinned: true } : {}) }
    return repair({ ...state, tabs: current ? state.tabs.map(item => item.id === tab.id ? tab : item) : [...state.tabs, tab],
      ...(action.background ? {} : { active: { ...state.active,application:group==='floating'?state.active.application:null,[group]:tab.id }, focused: group==='application'||group==='floating'?state.focused:group, ...revealGroup(state, group), ...rememberFile(state, tab) }) })
  }
  const tab = state.tabs.find(item => item.id === action.id)
  if (!tab) return state
  if (action.type === 'pin') return { ...state, tabs: state.tabs.map(item => item.id === action.id ? { ...item, pinned: !item.pinned } : item) }
  if (action.type === 'replace') return repair({ ...state,
    ...(action.document.kind === 'chat' && state.conversation?.id === tab.id ? { conversation: { id: tab.id, sessionId: action.document.sessionId } } : {}),
    tabs: state.tabs.map(item => item.id === action.id ? { ...action.document, id: item.id, group: item.group, pinned: item.pinned } : item) })
  if (action.type === 'select') return rememberFocusedChat({ ...state, active: { ...state.active,application:tab.group==='floating'?state.active.application:null, [tab.group]: tab.id }, focused: tab.group==='application'||tab.group==='floating'?state.focused:tab.group,
    ...revealGroup(state, tab.group), ...rememberFile(state, tab) })
  if(action.before===tab.id||!canPlaceDocument(tab,action.group))return state
  const tabs = state.tabs.filter(item => item.id !== tab.id), index = action.before ? tabs.findIndex(item => item.id === action.before && item.group === action.group) : -1
  tabs.splice(index < 0 ? tabs.length : index, 0, { ...tab, group: action.group })
  const sourceEmpty = action.collapseEmpty && tab.group !== action.group && !tabs.some(item => item.group === tab.group)
  const layout = sourceEmpty && editorGroups(state.layout).includes(tab.group) ? removeEditor(state.layout, tab.group) ?? state.layout : state.layout
  const moved = repair({ ...state, layout, tabs, active: { ...state.active, [action.group]: tab.id }, focused: action.group,
    ...revealGroup(state, action.group) })
  return editorGroups(state.layout).includes(tab.group) ? collapseEmptyEditorLayout(moved) : moved
}
