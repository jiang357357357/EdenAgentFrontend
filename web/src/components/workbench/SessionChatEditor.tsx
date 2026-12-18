import { useEffect, useLayoutEffect } from 'react'
import { useSessionRuntime } from '../../hooks/useSessionRuntime'
import { ChatConversation } from '../../pages/chat/ChatConversation'
import type { ChatPageProps } from '../../pages/chat/chat-page-props'
import { assistantFromParticipantSnapshot } from '../../lib/assistant-detail'
import { PluginUiSession } from '../plugin-ui/PluginUiProvider'
import type { ConversationDraft } from './workbench-state'
import type { ChatParticipantSelection } from './application-pages'

export function SessionChatEditor({ conversation, focused, base, onSessionCreated, registerChatSelection, onOpenSessionAssistantSwitcher }: {
  conversation: ConversationDraft; focused: boolean; base: ChatPageProps
  onSessionCreated: (documentId: string, sessionId: string) => void
  registerChatSelection: (selection: ChatParticipantSelection) => () => void
  onOpenSessionAssistantSwitcher: () => void
}) {
  const runtime = useSessionRuntime(true, { initialSessionID: conversation.sessionId, autoSelectFirst: false,
    manageGlobalRequests: false, sessionOnly: true, defaultParticipantID: base.defaultParticipantID })
  useEffect(() => {
    if (!conversation.sessionId && runtime.activeSessionId) onSessionCreated(conversation.id, runtime.activeSessionId)
  }, [conversation.id, conversation.sessionId, runtime.activeSessionId])
  const selected = runtime.activeSession
  const participants = selected?.participants
  const { activeSessionId, draftParticipantIDs, updateSessionParticipants } = runtime
  useLayoutEffect(() => {
    if (activeSessionId && !participants) return
    return registerChatSelection({
      documentId: conversation.id,
      title: selected?.title || conversation.title,
      participantIDs: activeSessionId ? participants?.map(participant => participant.characterID ?? participant.actorId) ?? [] : draftParticipantIDs,
      updateParticipants: updateSessionParticipants,
    })
  }, [activeSessionId, draftParticipantIDs, participants, registerChatSelection, selected?.title, conversation.id, conversation.title, updateSessionParticipants])
  const participant = selected?.participants?.[0]
  const assistant = participant && String(participant.characterID) !== String(base.assistant?.id)
    ? assistantFromParticipantSnapshot(participant) : base.assistant
  const bindings: ChatPageProps = { ...base, focused, sessions: runtime.sessions,
    activeSessionId: runtime.activeSessionId, activeSession: selected, assistant,
    activeCharacterAction: runtime.activeSessionId === base.activeSessionId ? base.activeCharacterAction : undefined,
    isThinking: runtime.isThinking, connectionFeedback: runtime.connectionFeedback,
    onDismissConnectionFeedback: runtime.dismissConnectionFeedback, onRetryConnectionSync: runtime.retryConnectionSync,
    runtimeError: runtime.runtimeError, activePendingPermissions: [],
    onHistoryBrowsingChange: runtime.setHistoryBrowsing,
    onLoadOlderMessages: runtime.loadOlderMessages, onSendMessage: runtime.sendMessage, onCompact: runtime.compactSession,
    onOpenSessionAssistantSwitcher,
    onPrepareDraftVoiceCall: runtime.prepareDraftVoiceCall,
    onAbort: async () => { await runtime.abortSession() }, onDeleteMessage: runtime.deleteMessage, onReadReplyText: runtime.readReplyText,
    onPermissionReply: runtime.respondPermission, permissionMode: runtime.permissionMode,
    activePendingQuestions: runtime.pendingQuestions, onQuestionReply: runtime.answerQuestion, onQuestionReject: runtime.dismissQuestion,
    onPermissionModeChange: runtime.updatePermissionMode, onFollowupSubagent: runtime.followupSubagent,
    onGetSubagentDetails: runtime.getSubagentThreadDetails, onInterruptSubagent: runtime.interruptSubagent,
  }
  return <PluginUiSession sessionId={runtime.activeSessionId || undefined}><ChatConversation {...bindings} /></PluginUiSession>
}
