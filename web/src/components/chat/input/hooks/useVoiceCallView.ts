import { useEffect, useMemo, useState } from 'react'
import type { CoreAssistant } from '../../../../lib/auth'
import { useDocumentLifecycle } from '../../../workbench/document-lifecycle'
import { callLobbyAsset, parseCallPreferences, type CallPreferences, type VoiceCallView } from '../voice-call-view'

type SavedPreferences = CallPreferences & { scope: string; storageError: boolean }
// Chat tabs can stay mounted. A save in one must update the others before their next call.
const listeners = new Set<(saved: SavedPreferences) => void>()

function preferences(scope: string): SavedPreferences {
  let raw = null
  try { raw = localStorage.getItem(scope) } catch { /* In-memory preferences still work. */ }
  return { scope, ...parseCallPreferences(raw), storageError: false }
}

export function useVoiceCallPreferences(workbench: string) {
  const scope = workbench + ':voice-call'
  const [saved, setSaved] = useState(() => preferences(scope))
  const { view, captions, storageError } = saved.scope === scope ? saved : preferences(scope)
  useEffect(() => {
    const update = (next: SavedPreferences) => { if (next.scope === scope) setSaved(next) }
    const sync = (event: StorageEvent) => { if (event.key === scope) setSaved(preferences(scope)) }
    listeners.add(update)
    window.addEventListener('storage', sync)
    return () => {
      listeners.delete(update)
      window.removeEventListener('storage', sync)
    }
  }, [scope])
  function save(patch: Partial<CallPreferences>) {
    const next = { view, captions, ...patch }
    let storageError = false
    try { localStorage.setItem(scope, JSON.stringify(next)) }
    catch { storageError = true }
    for (const update of listeners) update({ scope, ...next, storageError })
    return !storageError
  }
  return { view, captions, storageError, save }
}

export function useVoiceCallScene(view: VoiceCallView, assistant?: CoreAssistant | null) {
  const [failed, setFailed] = useState<string>()
  const asset = useMemo(() => callLobbyAsset(assistant), [assistant])
  const sceneKey = useMemo(() => asset && JSON.stringify([asset.skeleton_url, asset.atlas_url,
    asset.textures.map(t => [t.page_name, t.file_url])]), [asset])
  useEffect(() => { setFailed(undefined) }, [view, sceneKey])
  return {
    scene: view === 'memory-lobby' && failed !== sceneKey ? asset : undefined,
    sceneKey,
    resetFailure: () => setFailed(undefined),
    onFailure: () => setFailed(sceneKey),
  }
}

export function useVoiceCallView(assistant?: CoreAssistant | null) {
  const workbench = useDocumentLifecycle()?.store.scope ?? 'eden.standalone'
  const { view, captions, save } = useVoiceCallPreferences(workbench)
  return {
    ...useVoiceCallScene(view, assistant), captions,
    toggleCaptions: () => save({ captions: !captions }),
  }
}
