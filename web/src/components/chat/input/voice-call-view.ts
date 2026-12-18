import type { CoreAssistant, CoreCharacterSpineAsset } from '../../../lib/auth'
import { resolveAssistantAppearance } from '../../character/assistant-appearance.ts'

export type VoiceCallView = 'memory-lobby' | 'portrait'
export type CallPreferences = { view: VoiceCallView; captions: boolean }

export function parseCallPreferences(raw: string | null): CallPreferences {
  const defaults: CallPreferences = { view: 'memory-lobby', captions: true }
  if (!raw) return defaults
  try {
    const saved = JSON.parse(raw)
    return { view: saved?.view === 'portrait' ? 'portrait' : 'memory-lobby', captions: saved?.captions !== false }
  } catch { return defaults }
}

function usableLobby(asset?: CoreCharacterSpineAsset | null): asset is CoreCharacterSpineAsset {
  return Boolean(asset && asset.enabled !== false && asset.layout === 'memory-lobby' &&
    asset.skeleton_url && asset.atlas_url && asset.textures?.length &&
    asset.textures.every(page => page.page_name && page.file_url))
}

export function callLobbyAsset(assistant?: CoreAssistant | null) {
  const character = assistant?.character
  if (!character) return
  const { asset, costume } = resolveAssistantAppearance(assistant, { layout: 'memory-lobby' })
  if (usableLobby(asset)) return asset
  // Older profiles may supply only the flat asset list or a single asset.
  // Do not silently switch to another outfit to fill a missing scene.
  if (!costume && character.costumes?.length) return
  const key = costume?.costume_id ?? character.default_costume_id ?? character.spine_asset?.costume_key
  const scenes = [...(character.spine_assets ?? []), character.spine_asset].filter(usableLobby)
  const exact = scenes.find(item => item.costume_key === key)
  if (costume || exact) return exact
  if (!key && scenes.length === 1) return scenes[0]
  return scenes.find(item => !item.costume_key)
}
