import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => vite.close())
const { WorkbenchPhoneControl } = await vite.ssrLoadModule('/src/components/workbench/WorkbenchPhoneControl.tsx')
const { VoiceConversationPanel } = await vite.ssrLoadModule('/src/components/chat/input/VoiceConversationPanel.tsx')
const { SettingsPage, VideoCallModeOptions } = await vite.ssrLoadModule('/src/pages/settings/SettingsPage.tsx')
const render = (component, props) => renderToStaticMarkup(createElement(component, props))

test('settings keep pet controls on their own page with a dedicated voice category', () => {
  const embedded = render(SettingsPage, { account: 'test', onBack() {} })
  assert.match(embedded, /aria-label="设置分类"[^]*桌宠[^]*对话框[^]*语音与通话[^]*高级[^]*关于/)
  assert.match(embedded, /aria-label="返回"/)
  assert.match(embedded, /桌宠预览[^]*调整位置[^]*角色缩放/)
  assert.doesNotMatch(embedded, /视频电话模式|语音合成范围|aria-label="最小化"/)
  const standalone = render(SettingsPage, { account: 'test' })
  assert.match(standalone, /aria-label="最小化"[^]*aria-label="最大化或还原"[^]*aria-label="关闭"/)
  assert.doesNotMatch(standalone, /aria-label="返回"/)
})

test('the settings group shows the saved preference even without a current character', () => {
  const previous = globalThis.localStorage
  try {
    globalThis.localStorage = { getItem: key => key === 'account:voice-call' ? '{"view":"portrait","captions":false}' : null }
    const settings = render(VideoCallModeOptions, { workbench: 'account' })
    assert.match(settings, /role="radiogroup" aria-label="视频电话模式"/)
    assert.match(settings, /aria-checked="false"[^]*?记忆大厅/)
    assert.match(settings, /aria-checked="true"[^]*?角色特写/)
    const other = render(VideoCallModeOptions, { workbench: 'other' })
    assert.match(other, /aria-checked="true"[^]*?记忆大厅/)
    assert.match(other, /data-view="portrait"/)
    assert.match(other, /记忆大厅不可用/)
    assert.doesNotMatch(settings, /记忆大厅不可用|<dialog|挂断/)
  } finally {
    if (previous === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previous
  }
})

test('the workbench has direct call controls without a view menu, including while minimized', () => {
  for (const compact of [undefined, { elapsed: '00:15', muted: true }]) {
    const html = render(WorkbenchPhoneControl, { phone: { state: compact ? 'connected' : 'idle', compact } })
    assert.doesNotMatch(html, /记忆大厅|角色特写|视频电话模式|aria-haspopup="menu"/)
    assert.match(html, compact ? /aria-label="展开通话"/ : /aria-label="电话"/)
    if (compact) assert.match(html, /取消静音.*挂断/)
  }
})

test('the call dialog shows the selected view and keeps call actions separate from mode selection', () => {
  const html = render(VoiceConversationPanel, {
    actorName: '角色', view: { captions: true }, captions: { history: [] },
    elapsedLabel: '00:15', callPhase: 'connected', status: 'recording', level: 0,
  })
  assert.match(html, /data-view="portrait"/)
  assert.match(html, /收起通话/)
  assert.match(html, /字幕/)
  assert.match(html, /挂断/)
  assert.doesNotMatch(html, /记忆大厅|角色特写|视频电话模式|通话画面|aria-haspopup="menu"/)
})
