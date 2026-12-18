import type { MessageData } from "../../types"
import type { SessionParticipant } from "../../lib/agent-client"
import { resolveCoreAssetUrl, type CoreAssistant } from "../../lib/auth"

export function historyAssistant(
  message: MessageData,
  participants: SessionParticipant[],
  assistants: readonly CoreAssistant[],
) {
  if (message.role !== "assistant") return {}
  const speaker = message.speaker
  const participant = speaker
    ? participants.find(item => String(item.actorId) === String(speaker.actorId)
      && (speaker.characterID == null || item.characterID == null || String(item.characterID) === String(speaker.characterID)))
    : participants.length === 1 ? participants[0] : undefined
  const characterId = speaker?.characterID ?? participant?.characterID
  const profile = characterId == null ? undefined : assistants.find(item =>
    String(item.character?.id ?? item.character_id) === String(characterId),
  )
  return {
    actorName: participant?.actorName || participant?.characterName || profile?.name || profile?.character?.name,
    assistantAvatarUrl: resolveCoreAssetUrl(participant?.avatarUrl || profile?.character?.avatar_url),
  }
}
