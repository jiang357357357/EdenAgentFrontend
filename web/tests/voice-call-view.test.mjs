import assert from 'node:assert/strict'
import test from 'node:test'
import { callLobbyAsset, parseCallPreferences } from '../src/components/chat/input/voice-call-view.ts'
import { callFocus, frameCall } from '../src/components/character/renderer/spine/call-framing.ts'

const lobby = {
  layout: 'memory-lobby', costume_key: 'first', skeleton_url: 'demo.skel', atlas_url: 'demo.atlas',
  textures: [{ page_name: 'demo.png', file_url: '/demo.png' }],
}
const standee = { ...lobby, layout: 'standee', costume_key: 'second' }
const character = {
  default_costume_id: 'first', spine_assets: [lobby, standee],
  costumes: [
    { id: 1, costume_id: 'first', spine_assets: [lobby] },
    { id: 2, costume_id: 'second', spine_assets: [standee] },
  ],
}

test('new calls prefer a scene with captions and tolerate unavailable or outdated preferences', () => {
  for (const raw of [null, 'null', '{', '{"view":"unknown","captions":"no"}']) {
    assert.deepEqual(parseCallPreferences(raw), { view: 'memory-lobby', captions: true })
  }
  const saved = { view: 'portrait', captions: false }
  assert.deepEqual(parseCallPreferences(JSON.stringify(saved)), saved)
})

test('the phone uses the selected outfit without modifying the workbench layout or substituting a different outfit', () => {
  const assistant = Object.freeze({ character, visual_layout: 'standee', visual_costume_id: 1 })
  assert.equal(callLobbyAsset(assistant), lobby)
  assert.equal(callLobbyAsset({ ...assistant, visual_costume_id: 2 }), undefined)
  const costumes = character.costumes.map(item => ({ ...item, enabled: false }))
  assert.equal(callLobbyAsset({ character: { ...character, costumes } }), undefined)
})

test('legacy character assets support both single and flat representations, never disabled or incomplete scenes', () => {
  assert.equal(callLobbyAsset({ character: { spine_asset: lobby } }), lobby)
  assert.equal(callLobbyAsset({ character: { spine_assets: [lobby] } }), lobby)
  assert.equal(callLobbyAsset({ character: { spine_assets: [lobby], default_costume_id: 'second' } }), undefined)
  assert.equal(callLobbyAsset(null), undefined)
  for (const partial of [{ enabled: false }, { layout: 'standee' }, { skeleton_url: '' }, { atlas_url: '' },
    { textures: [] }, { textures: [{ page_name: 'missing' }] }]) {
    assert.equal(callLobbyAsset({ character: { spine_asset: { ...lobby, ...partial } } }), undefined)
  }
})

const bounds = { x: -1000, y: -1500, width: 2000, height: 1600 }
const rig = bones => ({ findBone: name => bones[name] ?? null })

test('the same pose stays on the right on wide windows and above captions on narrow windows', () => {
  const focus = callFocus(rig({
    Eye_L: { worldX: 750, worldY: -1100 }, Eye_R: { worldX: 910, worldY: -1160 },
    Touch_Eye: { worldX: 790, worldY: -1100 }, Touch_Point: { worldX: 850, worldY: -1190 },
  }), bounds)
  assert.ok(focus.rotation < 0 && focus.rotation >= -Math.PI / 2)
  for (const [width, height, x, y] of [[1440, 840, .714, .436], [390, 740, .53, .33]]) {
    const frame = frameCall(focus, bounds, width, height)
    const c = Math.cos(frame.rotation), s = Math.sin(frame.rotation)
    assert.ok(Math.abs(frame.x + frame.scale * (focus.x * c - focus.y * s) - x * width) < .001)
    assert.ok(Math.abs(frame.y + frame.scale * (focus.x * s + focus.y * c) - y * height) < .001)
  }
})

test('a narrow settings banner keeps the character to the right of the sample caption', () => {
  const focus = callFocus(rig({ Touch_Eye: { worldX: 0, worldY: 0 } }), bounds)
  const preview = frameCall(focus, bounds, 320, 170, true)
  assert.equal(preview.x, 320 * .714)
  assert.equal(preview.y, 170 * .436)
  assert.equal(frameCall(focus, bounds, 320, 170).x, 320 * .53)
})

test('a single anchor works without an eye pair, missing landmarks use normal Spine framing', () => {
  const focus = callFocus(rig({ Touch_Eye_Key: { worldX: 10, worldY: 25 } }), bounds)
  assert.ok(Number.isFinite(frameCall(focus, bounds, 960, 550).scale))
  assert.equal(callFocus(rig({}), bounds), undefined)
})
