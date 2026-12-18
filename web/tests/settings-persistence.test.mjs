import assert from 'node:assert/strict'
import test from 'node:test'
import { applyDesktopPetSettings, DEFAULT_PET_SETTINGS, saveDesktopPetChanges } from '../src/lib/desktop-window.ts'

test('settings send only changed fields and respect the normalized desktop result', async t => {
  const previous = globalThis.window
  t.after(() => {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
  const remote = { ...DEFAULT_PET_SETTINGS, speechVolume: 23, audioInputDeviceId: 'custom' }
  globalThis.window = { edenAgentDesktop: {
    async invoke(command, { settings }) {
      assert.equal(command, 'apply_pet_settings')
      assert.deepEqual(settings, { petScale: 125 })
      return { ...remote, ...settings }
    },
  } }
  assert.deepEqual(await saveDesktopPetChanges({ petScale: 125 }), { ...remote, petScale: 125 })

  globalThis.window.edenAgentDesktop.invoke = async () => { throw new Error('write failed') }
  await assert.rejects(saveDesktopPetChanges({ petScale: 130 }), /write failed/)
  assert.equal(await applyDesktopPetSettings(remote), remote)

  delete globalThis.window.edenAgentDesktop
  assert.equal(await saveDesktopPetChanges({ petScale: 130 }), undefined)
  assert.equal(await applyDesktopPetSettings(remote), remote)
})
