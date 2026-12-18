import type { CoreAssistant } from "./auth"
import type { SessionParticipant } from "./agent-client"

export function hasAssistantDetail(assistant?: CoreAssistant | null) {
  const character = assistant?.character
  return Boolean(
    character &&
    Array.isArray(character.visual_actions) &&
    Array.isArray(character.costumes) &&
    Array.isArray(character.spine_assets),
  )
}

export function resolveConversationAssistant(
  currentAssistant: CoreAssistant | null,
  availableAssistants: CoreAssistant[],
  conversationCharacterId?: string | number | null,
) {
  if (conversationCharacterId === undefined || conversationCharacterId === null) return currentAssistant
  const matches = (assistant?: CoreAssistant | null) =>
    Boolean(assistant && String(assistant.id) === String(conversationCharacterId))
  const listedAssistant = availableAssistants.find(matches)

  if (matches(currentAssistant) && hasAssistantDetail(currentAssistant)) return currentAssistant
  if (hasAssistantDetail(listedAssistant)) return listedAssistant
  if (matches(currentAssistant)) return currentAssistant
  // Never represent a stored conversation identity with a different current
  // assistant. The UI can then offer an explicit session rebind.
  return listedAssistant ?? null
}

export function assistantFromParticipantSnapshot(participant?: SessionParticipant): CoreAssistant | null {
  if (!participant) return null
  const characterId = Number(participant.characterID)
  if (!Number.isSafeInteger(characterId)) return null
  return {
    id: characterId,
    name: participant.actorName || participant.characterName || `角色 ${characterId}`,
    character_id: characterId,
    is_default: false,
    character: {
      id: characterId,
      name: participant.characterName || participant.actorName || `角色 ${characterId}`,
      signature: participant.signature,
      avatar_url: participant.avatarUrl,
      default_standing_image_url: participant.standingImageUrl,
      tts_config_id: participant.ttsConfigID,
      stt_config_id: participant.sttConfigID,
    },
  }
}
