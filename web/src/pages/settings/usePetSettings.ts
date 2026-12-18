import { useCallback, useEffect, useRef, useState } from "react"
import {
  DEFAULT_PET_SETTINGS, getDesktopPetSettings, listenDesktopPetSettings,
  previewDesktopPetSettings, saveDesktopPetChanges, type PetSettings,
} from "../../lib/desktop-window"

type SaveState = "idle" | "saving" | "saved" | "preview" | "failed"

export interface PetControls {
  settings: PetSettings
  patchSettings: (patch: Partial<PetSettings>) => void
}

export function usePetSettings() {
  const [settings, setSettings] = useState<PetSettings>(DEFAULT_PET_SETTINGS)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const edits = useRef<Partial<PetSettings> | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const previewFrame = useRef<number | undefined>(undefined)

  const flush = useCallback(async () => {
    const pending = edits.current
    if (!pending) return
    window.clearTimeout(timer.current)
    timer.current = undefined
    setSaveState("saving")
    try {
      const saved = await saveDesktopPetChanges(pending)
      // A second edit while the host was writing already includes this patch.
      if (edits.current !== pending) return
      if (!saved) {
        setSaveState("preview")
        return
      }
      edits.current = null
      setSettings(current => ({ ...current, ...saved }))
      setSaveState("saved")
    } catch {
      if (edits.current === pending) setSaveState("failed")
    }
  }, [])

  const patchSettings = useCallback((patch: Partial<PetSettings>) => {
    edits.current = { ...edits.current, ...patch }
    setSettings(current => ({ ...current, ...patch }))
    setSaveState("saving")
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 120)
  }, [flush])

  const patchPetScale = (petScale: number) => {
    patchSettings({ petScale })
    if (previewFrame.current !== undefined) return
    previewFrame.current = window.requestAnimationFrame(() => {
      previewFrame.current = undefined
      const scale = edits.current?.petScale
      if (scale !== undefined) void previewDesktopPetSettings({ petScale: scale })
    })
  }

  useEffect(() => {
    let disposed = false
    let receivedUpdate = false
    let unsubscribe: (() => void) | undefined
    const receive = (next: PetSettings) => {
      if (disposed) return
      // Keep unsaved fields across desktop broadcasts and late initial reads.
      setSettings({ ...next, ...edits.current })
    }
    void getDesktopPetSettings().then(settings => {
      if (!receivedUpdate) receive(settings)
    })
    void listenDesktopPetSettings(next => {
      receivedUpdate = true
      receive(next)
    }).then(cleanup => {
      unsubscribe = cleanup
      if (disposed) cleanup?.()
    })
    return () => {
      disposed = true
      unsubscribe?.()
      if (previewFrame.current !== undefined) window.cancelAnimationFrame(previewFrame.current)
      // The user can navigate away before the debounce expires.
      if (timer.current !== undefined && edits.current) {
        window.clearTimeout(timer.current)
        void saveDesktopPetChanges(edits.current).catch(() => undefined)
      }
    }
  }, [])

  useEffect(() => {
    if (settings.clickThrough && settings.characterDraggable) patchSettings({ clickThrough: false })
  }, [settings.characterDraggable, settings.clickThrough, patchSettings])

  useEffect(() => {
    if (saveState !== "saved") return
    const timeout = window.setTimeout(() => setSaveState("idle"), 1800)
    return () => window.clearTimeout(timeout)
  }, [saveState])

  return { settings, patchSettings, patchPetScale, reset: () => patchSettings(DEFAULT_PET_SETTINGS),
    saveState, retry: flush }
}
