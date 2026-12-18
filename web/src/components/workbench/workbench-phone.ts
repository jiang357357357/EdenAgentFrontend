import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import { useDocumentLifecycle } from './document-lifecycle'

export type PhoneState = 'idle' | 'dialing' | 'connected' | 'failed'
type MinimizedCall = {
  elapsed: string
  muted: boolean
  muteDisabled: boolean
  toggleMute(): void
  hangUp(): void
}
export type WorkbenchPhone = {
  documentId: string
  state: PhoneState
  unavailable: string
  compact?: MinimizedCall
  open(): void
}

export const WorkbenchPhoneSlot = createContext<((phone: WorkbenchPhone) => () => void) | null>(null)

export function useWorkbenchPhone(state: PhoneState, unavailable: string, open: () => void, compact?: MinimizedCall) {
  const register = useContext(WorkbenchPhoneSlot)
  const documentId = useDocumentLifecycle()?.id
  const actions = useRef({ open, compact })
  useLayoutEffect(() => { actions.current = { open, compact } }, [open, compact])
  const { elapsed, muted = false, muteDisabled = false } = compact ?? {}
  useLayoutEffect(() => {
    if (!register || !documentId) return
    return register({
      documentId, state, unavailable, open: () => actions.current.open(),
      compact: elapsed ? {
        elapsed, muted, muteDisabled,
        toggleMute: () => actions.current.compact?.toggleMute(),
        hangUp: () => actions.current.compact?.hangUp(),
      } : undefined,
    })
  }, [register, documentId, state, unavailable, elapsed, muted, muteDisabled])
}
