import assert from 'node:assert/strict'
import test from 'node:test'
import { displayEditorLayout, initialWorkbench, restoreWorkbench, serializeWorkbench, sideEditorGroup, workbenchReducer as reduce } from '../src/components/workbench/workbench-state.ts'
import { applicationPageTitles } from '../src/components/workbench/application-pages.ts'
import { workbenchGeometry } from '../src/components/workbench/workbench-geometry.ts'
import { editorGroups } from '../src/components/workbench/editor-layout.ts'
const chat = id => ({ id: `chat:${id}`, kind: 'chat', sessionId: id, title: id })
const browser = id => ({ id: `browser:${id}`, kind: 'browser', title: id })
const file = id => ({ id: `file:${id}`, kind: 'file', sessionId: id, title: id, path: id + '.txt' })
const plugin = { id: 'plugin:ledger', kind: 'plugin', viewKey: 'ledger/main', title: '记账本' }
test('shared previews never enter workspace recents or saved tabs, and keep the file panel open', () => {
  const panel = { id: 'workspace:side', kind: 'workspace', title: '文件', sessionId: 'a' }
  const base = reduce(initialWorkbench(), { type: 'open', group: sideEditorGroup, document: panel })
  const shared = { id: 'shared:a:lib:1', kind: 'shared-file', sessionId: 'a', title: 'note.txt', directoryPath: 'E:/library',
    directoryRevision: 'r1', spaceId: 'lib', fileId: '1', relativePath: 'folder/note.txt' }
  const state = reduce(base, { type: 'open', group: 'main', document: shared })
  assert.equal(state.active.main, shared.id)
  assert.equal(state.active[sideEditorGroup], panel.id)
  assert.equal(workbenchGeometry(state, 360, 680, true).auxiliaryVisible, false)
  assert.equal(workbenchGeometry(state, 1800, 800, true).auxiliaryVisible, true)
  assert.equal(state.recentFiles, undefined)
  const saved = serializeWorkbench(state)
  assert.doesNotMatch(saved, /shared:a|note\.txt|E:\/library/)
  assert.equal(restoreWorkbench(saved).active[sideEditorGroup], panel.id)
})
test('chat and file tabs share an editor group and retain their respective session bindings', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: file('a') })
  state = reduce(state, { type: 'open', document: chat('b') })
  assert.deepEqual(state.tabs.map(tab => tab.group), ['main', 'main'])
  assert.equal(state.focused, 'main')
  assert.equal(state.active.main, 'chat:b')
  state = reduce(state, { type: 'select', id: 'file:a' })
  assert.equal(state.active.main, 'file:a')
  assert.deepEqual(state.conversation, { id: 'chat:b', sessionId: 'b' })
  assert.equal(state.tabs[0].sessionId, 'a')
  assert.deepEqual(restoreWorkbench(JSON.stringify(state)), state)
})
test('the side panel opens independently and preserves its tabs and width when hidden', () => {
  const base = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  const open = reduce(base, { type: 'toggleSideEditor' })
  assert.equal(workbenchGeometry(open, 360, 680, true).auxiliaryVisible, false)
  assert.equal(open.active.main, 'chat:a')
  assert.deepEqual(editorGroups(displayEditorLayout(open)), ['main', sideEditorGroup])
  const picker = { id: 'workspace:side', kind: 'workspace', title: '文件', sessionId: 'a' }
  const added = reduce(open, { type: 'open', group: sideEditorGroup, document: picker })
  const resized = reduce(added, { type: 'resize', id: displayEditorLayout(added).id, ratio: .71 })
  const closed = reduce(resized, { type: 'toggleSideEditor' })
  assert.equal(closed.active[sideEditorGroup], picker.id)
  assert.equal(closed.focused, 'main')
  assert.deepEqual(editorGroups(displayEditorLayout(closed)), ['main'])
  const restored = restoreWorkbench(JSON.stringify(closed))
  assert.deepEqual(restored, closed)
  const reopened = reduce(restored, { type: 'select', id: picker.id })
  assert.equal(displayEditorLayout(reopened).ratio, .71)
  assert.equal(reopened.focused, sideEditorGroup)
  assert.equal(reopened.active.main, 'chat:a')
})
test('opening web tabs reveals the right panel without replacing the active chat or file', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  state = reduce(state, { type: 'open', document: browser('command') })
  assert.deepEqual(editorGroups(displayEditorLayout(state)), ['main', sideEditorGroup])
  assert.equal(state.active.main, 'chat:a')
  assert.equal(state.focused, sideEditorGroup)
  assert.equal(state.active[sideEditorGroup], 'browser:command')
  state = reduce(state, { type: 'resize', id: displayEditorLayout(state).id, ratio: .68 })
  state = reduce(state, { type: 'toggleSideEditor' })
  state = reduce(state, { type: 'open', document: file('b') })
  state = reduce(state, { type: 'open', document: browser('agent'), group: 'main' })
  assert.deepEqual(state.sideEditor, { open: true, ratio: .68 })
  assert.equal(state.active.main, 'file:b')
  assert.equal(state.active[sideEditorGroup], 'browser:agent')
  assert.deepEqual(state.conversation, { id: 'chat:a', sessionId: 'a' })
  assert.equal(workbenchGeometry(state, 520, 750, false).compact, true)
  state = reduce(state, { type: 'close', id: 'browser:agent' })
  assert.equal(state.active[sideEditorGroup], 'browser:command')
  assert.equal(state.active.main, 'file:b')
})

test('opening a site replaces only the side launcher and navigation respects manual moves', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  state = reduce(state, { type: 'open', document: { id: 'start', kind: 'start', title: '新标签页' } })
  state = reduce(state, { type: 'open', document: browser('site') })
  state = reduce(state, { type: 'close', id: 'start' })
  assert.equal(state.active[sideEditorGroup], 'browser:site')
  assert.equal(state.active.main, 'chat:a')
  state = reduce(state, { type: 'move', id: 'browser:site', group: 'main' })
  state = reduce(state, { type: 'replace', id: 'browser:site', document: { ...browser('site'), title: 'Next page' } })
  state = reduce(state, { type: 'open', document: browser('link') })
  assert.equal(state.active.main, 'browser:site')
  assert.equal(state.active[sideEditorGroup], 'browser:link')
})

test('opening a file from the side panel places the document in the main tab strip', () => {
  const base = reduce(initialWorkbench(), { type: 'toggleSideEditor' })
  const opened = reduce(base, { type: 'open', group: sideEditorGroup, document: file('a') })
  assert.equal(opened.tabs[0].group, 'main')
  assert.equal(opened.active.main, 'file:a')
  assert.equal(opened.sideEditor.open, true)
  assert.equal(reduce(opened, { type: 'move', id: 'file:a', group: sideEditorGroup }), opened)
  const restored = restoreWorkbench(JSON.stringify({ ...base, tabs: [{ ...file('a'), group: sideEditorGroup }] }))
  assert.equal(restored.tabs[0].group, 'main')
  assert.equal(restored.sideEditor.open, true)
})
test('restoring an open legacy pane preserves the unified tabs and restores its separate launcher', () => {
  const split = reduce(initialWorkbench(), { type: 'split', group: 'main', axis: 'horizontal' })
  const restored = restoreWorkbench(JSON.stringify({ ...split, version: 2, editorPanelOpen: true, conversationRatio: .6,
    focused: 'conversation', conversation: { id: 'chat:a', sessionId: 'a' }, tabs: [{ ...file('a'), group: 'main' }] }))
  assert.deepEqual(restored.tabs.map(tab => tab.group), ['main', 'main'])
  assert.deepEqual(editorGroups(displayEditorLayout(restored)), ['main', sideEditorGroup])
  assert.equal(displayEditorLayout(restored).ratio, .6)
})
test('a manual chat and file split falls back to one tab strip when the window is narrow', () => {
  const state = reduce(reduce(initialWorkbench(), { type: 'open', document: chat('a') }),
    { type: 'split', group: 'main', axis: 'horizontal', id: 'chat:a' })
  assert.equal(workbenchGeometry(state, 1500, 800, false).compact, false)
  assert.equal(workbenchGeometry(state, 710, 800, false).compact, true)
  assert.deepEqual(restoreWorkbench(JSON.stringify(state)), state)
})
test('new-tab launchers and recent files restore independently from conversations', () => {
  const view = { id: 'chat:a', sessionId: 'a' }
  const start = { id: 'start:home', kind: 'start', title: '新标签页' }
  const document = file('a')
  let state = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  state = reduce(state, { type: 'open', document: start, group: 'main' })
  state = reduce(state, { type: 'open', document })
  state = reduce(state, { type: 'close', id: document.id })
  const restored = restoreWorkbench(JSON.stringify(state))
  assert.deepEqual(restored.conversation, view)
  assert.deepEqual(restored.tabs, [{ ...chat('a'), group: 'main' }, { ...start, group: sideEditorGroup }])
  assert.deepEqual(restored.recentFiles, [{ title: 'a', sessionId: 'a', path: 'a.txt' }])
  assert.deepEqual(reduce(restored, { type: 'removeFiles', sessionId: 'a' }).recentFiles, [])
})
test('the workspace picker stays open in its editor group when a file is selected', () => {
  const picker = { id: 'workspace:main:a', kind: 'workspace', title: '文件', sessionId: 'a' }
  const workspace = reduce(initialWorkbench(), { type: 'open', group: 'main', document: picker })
  const withFile = reduce(workspace, { type: 'open', group: 'main', document: file('a') })
  const restored = restoreWorkbench(JSON.stringify(withFile))
  assert.deepEqual(restored.tabs[0], { ...picker, group: 'main' })
  assert.equal(restored.active.main, 'file:a')
  assert.equal(reduce(restored, { type: 'close', id: 'file:a' }).active.main, picker.id)
})
test('explicit four-column mode arranges chat, file and browser tabs beside the character', () => {
  const view={id:'chat:a',sessionId:'a'}
  let state=reduce(initialWorkbench(),{type:'open',document:chat('a')})
  state=reduce(state,{type:'open',document:file('a')})
  state=reduce(state,{type:'fourColumns'})
  state=reduce(state,{type:'open',document:{id:'web',kind:'browser',title:'Browser'}})
  assert.equal(state.tabs.find(tab=>tab.id==='file:a').group,state.columnGroups.file)
  assert.equal(state.tabs.find(tab=>tab.id==='web').group,state.columnGroups.browser)
  assert.equal(state.tabs.find(tab=>tab.id==='page:character').group,'auxiliary')
  assert.deepEqual(state.conversation,view)
  assert.equal(state.tabs.find(tab=>tab.id==='chat:a').group,state.columnGroups.chat)
  assert.equal(state.columnGroups.browser, sideEditorGroup)
  assert.deepEqual(editorGroups(displayEditorLayout(state)),[state.columnGroups.chat,state.columnGroups.file,sideEditorGroup])
  assert.equal(state.sideEditor.open,true)
  const restored=restoreWorkbench(serializeWorkbench(state))
  assert.deepEqual(restored.columnGroups,state.columnGroups)
  assert.equal(restored.tabs.some(tab=>tab.kind==='browser'),false)
  assert.equal(restored.active[sideEditorGroup],null)
  const constrained = workbenchGeometry(state,1000,800,true)
  assert.ok(constrained.sidebarWidth >= 220)
  assert.equal(constrained.compact,true)
})
test('four columns reuse a hidden web tab and keep the existing panel width', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  state = reduce(state, { type: 'open', document: browser('a') })
  state = reduce(state, { type: 'resize', id: displayEditorLayout(state).id, ratio: .7 })
  state = reduce(state, { type: 'toggleSideEditor' })
  state = reduce(state, { type: 'fourColumns' })
  assert.deepEqual(state.sideEditor, { open: true, ratio: .7 })
  assert.equal(state.active[sideEditorGroup], 'browser:a')
  assert.equal(state.active[state.columnGroups.chat], 'chat:a')
  assert.deepEqual(editorGroups(displayEditorLayout(state)), ['main', 'editor-1', sideEditorGroup])
  state = reduce(state, { type: 'open', document: browser('b') })
  assert.equal(state.active[sideEditorGroup], 'browser:b')
  assert.equal(editorGroups(displayEditorLayout(state)).length, 3)
})

test('a narrow workspace keeps web tabs accessible without losing the character column preference', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: chat('a') })
  state = reduce(state, { type: 'fourColumns' })
  state = reduce(state, { type: 'open', document: browser('web') })
  const geometry = width => workbenchGeometry(state, width, 800, state.sideOpen)
  assert.equal(geometry(1820).auxiliaryVisible, true)
  assert.equal(geometry(550).auxiliaryVisible, false)
  assert.equal(state.sideOpen, true)
  state = reduce(state, { type: 'focus', group: 'auxiliary' })
  assert.equal(geometry(550).auxiliaryVisible, true)
  state = reduce(state, { type: 'select', id: 'chat:a' })
  assert.equal(geometry(550).auxiliaryVisible, false)
  assert.equal(geometry(1820).auxiliaryVisible, true)
})

test('old four-column layouts drop only an empty legacy browser column on restore', () => {
  const group = id => ({ type: 'group', id })
  const legacy = { ...initialWorkbench(), tabs: [{ ...chat('a'), group: 'main' }, { ...file('b'), group: 'editor-1' }],
    columnGroups: { chat: 'main', file: 'editor-1', browser: 'editor-2' }, nextGroup: 3,
    layout: { type: 'split', id: 'split:editor-1', axis: 'horizontal', ratio: 1/3, children: [group('main'),
      { type: 'split', id: 'split:editor-2', axis: 'horizontal', ratio: .5, children: [group('editor-1'), group('editor-2')] }] } }
  const restored = restoreWorkbench(JSON.stringify(legacy))
  assert.deepEqual(editorGroups(displayEditorLayout(restored)), ['main', 'editor-1', sideEditorGroup])
  assert.equal(restored.columnGroups.browser, sideEditorGroup)
  assert.equal(restored.active.main, 'chat:a')
  assert.equal(restored.active['editor-1'], 'file:b')
  legacy.tabs.push({ ...plugin, group: 'editor-2' })
  assert.equal(restoreWorkbench(JSON.stringify(legacy)).active['editor-2'], plugin.id)
})

test('restoring an empty editor collapses its unused splits while keeping the character pane', () => {
  const state = reduce(initialWorkbench(), { type: 'fourColumns' })
  const restored = restoreWorkbench(JSON.stringify(state))
  assert.deepEqual(restored.layout, { type: 'group', id: 'main' })
  assert.equal(restored.columnGroups, undefined)
  assert.equal(restored.active.auxiliary, 'page:character')
})
test('the previous independent chat becomes a tab under its original draft identity', () => {
  const state = restoreWorkbench(JSON.stringify({ ...initialWorkbench(), version: 2, focused: 'conversation',
    conversation: { id: 'chat:draft:a', sessionId: '' }, tabs: [{ ...file('a'), group: 'main' }], active: { main: 'file:a' } }))
  assert.deepEqual(state.tabs.map(tab => [tab.id, tab.group]), [['chat:draft:a', 'main'], ['file:a', 'main']])
  assert.equal(state.active.main, 'chat:draft:a')
  assert.equal(state.focused, 'main')
  const closed = reduce(state, { type: 'close', id: 'chat:draft:a' })
  assert.deepEqual(restoreWorkbench(JSON.stringify(closed)), closed)
})
test('closing, reordering and restoring editors preserves valid group selection and sizes', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: file('a') })
  state = reduce(state, { type: 'open', document: plugin })
  state = reduce(state, { type: 'move', id: plugin.id, group: 'main', before: 'file:a' })
  state = reduce(state, { type: 'layout', patch: { sideWidth: 512, bottomOpen: true } })
  assert.deepEqual(restoreWorkbench(JSON.stringify(state)), state)
  assert.deepEqual(state.tabs.map(tab => tab.id), [plugin.id, 'file:a'])
  state = reduce(state, { type: 'close', id: plugin.id })
  assert.equal(state.active.main, 'file:a')
})
test('corrupt and untrusted saved layouts cannot create unknown document kinds, duplicate editors or extreme sizes', () => {
  assert.deepEqual(restoreWorkbench('{'), initialWorkbench())
  const state = restoreWorkbench(JSON.stringify({ ...initialWorkbench(), sidebarWidth: -90, sideWidth: 1e20,
    active: { main: 'missing', auxiliary: {} }, tabs: [{ ...file('a'), group: 'main' }, { ...file('a'), group: 'main' },
      { ...plugin, group: 'auxiliary' }, { id: 'x', title: 'x', kind: 'execute', group: 'main' }] }))
  assert.equal(state.tabs.length, 2)
  assert.equal(state.sidebarWidth, 220)
  assert.equal(state.sideWidth, 800)
  assert.equal(state.active.main, 'file:a')
  assert.equal(state.active.auxiliary, plugin.id)
})
test('recursive horizontal and vertical groups survive restoration and merging without losing documents',()=>{
  let state=reduce(initialWorkbench(),{type:'open',document:file('a')})
  state=reduce(state,{type:'split',group:'main',axis:'horizontal',id:'file:a'})
  state=reduce(state,{type:'split',group:'editor-1',axis:'vertical'})
  assert.equal(state.layout.children[1].axis,'vertical')
  state=reduce(state,{type:'resize',id:'split:editor-1',ratio:.63})
  assert.deepEqual(restoreWorkbench(JSON.stringify(state)),state)
  state=reduce(state,{type:'merge',group:'editor-1'})
  assert.ok(state.tabs.some(tab=>tab.id==='file:a'))
  assert.equal(state.tabs[0].group,'main')
})
test('schema 1 migrates side tabs into a separate tool container and freezes plugin session scope',()=>{
  const state=restoreWorkbench(JSON.stringify({version:1,tabs:[{...chat('a'),group:'side'},{...plugin,group:'main'}],active:{main:plugin.id,side:'chat:a'},focused:'main'}))
  assert.equal(state.version,3)
  assert.equal(state.layout.type,'group')
  assert.deepEqual(state.conversation,{id:'chat:a',sessionId:'a'})
  assert.equal(state.tabs.length,2)
  assert.equal(state.tabs.find(tab=>tab.id===plugin.id).sessionId,'a')
})
test('restoring a deliberate split retains its chat and file groups', () => {
  const state = restoreWorkbench(JSON.stringify({ ...initialWorkbench(), focused: 'main',
    layout:{ type:'split',id:'split:editor-1',axis:'horizontal',ratio:.5,
      children:[{type:'group',id:'main'},{type:'group',id:'editor-1'}] },
    tabs:[{...chat('a'),group:'main'},{...file('b'),group:'editor-1'}],
    active:{main:'chat:a','editor-1':'file:b'} }))
  assert.deepEqual(editorGroups(state.layout),['main','editor-1'])
  assert.deepEqual(state.tabs.map(tab=>tab.id),['chat:a','file:b'])
  assert.equal(state.focused,'main')
  assert.deepEqual(state.conversation,{id:'chat:a',sessionId:'a'})
})
test('changing a session workspace removes clean files bound to that session and keeps protected drafts', () => {
  let state = reduce(initialWorkbench(), { type: 'open', document: plugin })
  for (const id of ['a', 'b']) state = reduce(state, { type: 'open', document: { id, kind: 'file', title: id, path: 'same.txt', sessionId: id } })
  state = reduce(state, { type: 'open', document: { id: 'draft', kind: 'file', title: 'draft', path: 'draft.txt', sessionId: 'a' } })
  state = reduce(state, { type: 'removeFiles', sessionId: 'a', keep: ['draft'] })
  assert.deepEqual(state.tabs.map(tab => tab.id), [plugin.id, 'b', 'draft'])
})

test('application pages cannot open or replace split documents, and old application tabs are discarded',()=>{
  let state=reduce(initialWorkbench(),{type:'open',document:file('a')})
  state=reduce(state,{type:'split',group:'main',axis:'horizontal'})
  for(const [page,title] of Object.entries(applicationPageTitles)) {
    const document={id:'page:'+page,kind:'page',page,title}
    assert.equal(reduce(state,{type:'open',document}),state)
    assert.equal(reduce(state,{type:'replace',id:'file:a',document}),state)
  }
  const restored=restoreWorkbench(JSON.stringify({...state,tabs:[...state.tabs,{id:'page:selfAwake',kind:'page',page:'selfAwake',title:'自醒',group:'editor-1'}],
    active:{...state.active,'editor-1':'page:selfAwake'}}))
  assert.deepEqual(restored.layout,state.layout)
  assert.deepEqual(restored.tabs,state.tabs)
  assert.equal(restored.active['editor-1'],null)
  const portrait=reduce(restored,{type:'open',document:{id:'page:character',kind:'page',page:'character',title:'角色立绘'},group:'auxiliary'})
  assert.equal(portrait.tabs.at(-1).page,'character')
  assert.equal(portrait.tabs.at(-1).title,'角色栏')
})
