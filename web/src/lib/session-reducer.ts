import type {
  ApiEvent,
  ApiMessage,
  ApiMessageInfo,
  ApiPart,
  ApiSession,
} from "./agent-client"
import {
  isApiAgentPart,
  isApiCompactionPart,
  isApiFilePart,
  isApiPatchPart,
  isApiReasoningPart,
  isApiRetryPart,
  isApiSnapshotPart,
  isApiStickerPart,
  isApiStepFinishPart,
  isApiStepStartPart,
  isApiSubtaskPart,
  isApiTextPart,
  isApiToolPart,
} from "./agent-client"
import {
  applyCompanionSpeakerEvent,
  completeCompanionDirectorRun,
  directorRunForLocalPrompt,
  latestCompanionDirectorRun,
  prependCompanionDirectorRuns,
  setCompanionDirectorPlan,
  startCompanionDirectorRun,
} from "./companion-director-state"
import { upsertSubagentThread } from "./subagent-state"
import { findOptimisticUserHandoff, isSteerMessage } from "./message-identity"
import type {
  PendingPermission,
  PendingQuestion,
  PromptAttachment,
  Role,
  RuntimeAgentPart,
  RuntimeCompactionPart,
  RuntimeFilePart,
  RuntimeMessage,
  RuntimePatchPart,
  RuntimePart,
  RuntimeReasoningPart,
  RuntimeRetryPart,
  RuntimeSession,
  RuntimeSnapshotPart,
  RuntimeStickerPart,
  RuntimeState,
  RuntimeStepFinishPart,
  RuntimeStepStartPart,
  RuntimeSubtaskPart,
  SubagentThread,
  CoordinationBatch,
  CompanionDirectorRun,
  RuntimeTextPart,
  RuntimeToolPart,
  RuntimeUnknownPart,
} from "../types"
import { removeSessionState } from "./session-delete-state"
import { reconcileRuntimeSessionStatus } from "./session-stream-state"
import { applyTurnTiming, isTurnTimingEvent } from "./turn-timing"
import { pruneSessionHistories } from "./session-history-cache"
import { sessionArchiveEvent, sessionArchiveState } from "./session-archive-state"
import { sessionPinEvent, sessionPinState } from "./session-pin-state"
import { sessionProjectEvent, sessionProjectState } from "./session-project-state"

interface LocalUserMessageAction {
  type: "localUserMessage"
  sessionID: string
  messageID: string
  createdAt: number
  content: string
  attachments: PromptAttachment[]
  followUp: boolean
}

export type RuntimeAction =
  | { type: "reset" }
  | { type: "pruneHistories" }
  | { type: "historyBrowsing"; sessionID: string; browsing: boolean }
  | { type: "invalidateInactiveSessions" }
  | { type: "hydrateSessions"; sessions: ApiSession[]; autoSelectFirst?: boolean }
  | { type: "hydrateMessages"; sessionID: string; messages: ApiMessage[]; hasMore: boolean; nextCursor?: string | null; directorRuns?: CompanionDirectorRun[] }
  | { type: "prependMessages"; sessionID: string; messages: ApiMessage[]; hasMore: boolean; nextCursor?: string | null; directorRuns?: CompanionDirectorRun[] }
  | { type: "loadingOlderMessages"; sessionID: string; loading: boolean }
  | { type: "hydratePermissions"; permissions: PendingPermission[] }
  | { type: "hydrateQuestions"; questions: PendingQuestion[] }
  | { type: "resolveQuestion"; requestID: string }
  | { type: "setActiveSession"; sessionID?: string }
  | { type: "setSessionStatus"; sessionID: string; status: RuntimeSession["status"]; expectedSession?: RuntimeSession }
  | { type: "removeSession"; sessionID: string }
  | LocalUserMessageAction
  | { type: "localUserMessageAccepted"; sessionID: string; messageID: string; turnID?: string }
  | { type: "localUserMessageFailed"; sessionID: string; messageID: string; error: string; followUp: boolean }
  | { type: "event"; event: ApiEvent }
  | { type: "connectionState"; state: RuntimeState["connectionState"] }
  | { type: "connectionError"; error?: string }

export const initialRuntimeState: RuntimeState = {
  sessions: {},
  sessionOrder: [],
  permissions: {},
  permissionOrder: [],
  questions: {},
  questionOrder: [],
  activeSessionId: undefined,
  connectionState: "connecting",
  connectionError: undefined,
}

function sortIdsByValue(order: string[]) {
  order.sort((left, right) => left.localeCompare(right))
}

function sortSessionsByActivity(state: RuntimeState) {
  state.sessionOrder.sort((left, right) => {
    const leftSession = state.sessions[left], rightSession = state.sessions[right]
    const pins = Number(Boolean(rightSession?.pinned)) - Number(Boolean(leftSession?.pinned))
    if (pins) return pins
    if (leftSession?.pinned && rightSession?.pinned) {
      const recency = (rightSession.pinUpdatedAt ?? 0) - (leftSession.pinUpdatedAt ?? 0)
      if (recency) return recency
    }
    const leftTime = state.sessions[left]?.updatedAt ?? 0
    const rightTime = state.sessions[right]?.updatedAt ?? 0
    return rightTime - leftTime
  })
}

function upsertPermission(state: RuntimeState, permission: PendingPermission) {
  state.permissions[permission.id] = permission
  if (!state.permissionOrder.includes(permission.id)) {
    state.permissionOrder.push(permission.id)
  }
  sortIdsByValue(state.permissionOrder)
}

function removePermission(state: RuntimeState, requestID: string) {
  if (!state.permissions[requestID]) return
  delete state.permissions[requestID]
  state.permissionOrder = state.permissionOrder.filter((id) => id !== requestID)
}

function replacePermissions(state: RuntimeState, permissions: PendingPermission[]) {
  state.permissions = {}
  state.permissionOrder = []
  for (const permission of permissions) {
    upsertPermission(state, permission)
  }
}

function upsertQuestion(state: RuntimeState, question: PendingQuestion) {
  state.questions[question.id] = question
  if (!state.questionOrder.includes(question.id)) {
    state.questionOrder.push(question.id)
  }
  sortIdsByValue(state.questionOrder)
}

function removeQuestion(state: RuntimeState, requestID: string) {
  if (!state.questions[requestID]) return
  delete state.questions[requestID]
  state.questionOrder = state.questionOrder.filter((id) => id !== requestID)
}

function replaceQuestions(state: RuntimeState, questions: PendingQuestion[]) {
  state.questions = {}
  state.questionOrder = []
  for (const question of questions) {
    upsertQuestion(state, question)
  }
}

function upsertSession(state: RuntimeState, info: ApiSession): RuntimeSession {
  const existing = state.sessions[info.id]
  const persistedDirectorRun = latestCompanionDirectorRun(info.directorRuns)
  const restoredDirectorRun =
    existing?.directorRun?.status === "planning"
      ? existing.directorRun
      : persistedDirectorRun ?? existing?.directorRun
  const session: RuntimeSession = existing
    ? {
        ...existing,
        ...sessionArchiveState(existing, info.archived, info.time.updated),
        ...sessionPinState(existing, info.pinned, info.pinUpdatedAt ?? 0),
        ...sessionProjectState(existing, info),
        status: reconcileRuntimeSessionStatus(existing.status, info.runtimeStatus),
        activeTurnID: info.activeTurnID === undefined ? existing.activeTurnID : info.activeTurnID ?? undefined,
        title: info.title || existing.title || "新会话",
        contextTokens: info.contextTokens ?? existing.contextTokens,
        tokenBreakdown: info.tokenBreakdown ?? existing.tokenBreakdown,
        createdAt: info.time.created,
        updatedAt: info.time.updated,
        mode: info.mode ?? existing.mode,
        participants: info.participants ?? existing.participants,
        directorPolicy: info.directorPolicy ?? existing.directorPolicy,
        directorRun: restoredDirectorRun,
        directorRuns: info.directorRuns ?? existing.directorRuns,
        agentThreads: info.agentThreads ?? existing.agentThreads,
      }
    : {
        id: info.id,
        ...sessionArchiveState(undefined, info.archived, info.time.updated),
        ...sessionPinState(undefined, info.pinned, info.pinUpdatedAt ?? 0),
        ...sessionProjectState(undefined, info),
        title: info.title || "新会话",
        contextTokens: info.contextTokens,
        tokenBreakdown: info.tokenBreakdown,
        status: info.runtimeStatus ?? "idle",
        activeTurnID: info.activeTurnID ?? undefined,
        messageOrder: [],
        messages: {},
        createdAt: info.time.created,
        updatedAt: info.time.updated,
        hydrated: false,
        hasMoreMessages: false,
        loadingOlderMessages: false,
        mode: info.mode,
        participants: info.participants ?? [],
        directorPolicy: info.directorPolicy,
        directorRun: restoredDirectorRun,
        directorRuns: info.directorRuns ?? [],
        agentThreads: info.agentThreads ?? [],
      }
  state.sessions[info.id] = session
  if (!state.sessionOrder.includes(info.id)) {
    state.sessionOrder.push(info.id)
  }
  sortSessionsByActivity(state)
  return session
}

function upsertDirectorRun(session: RuntimeSession, run: import("../types").CompanionDirectorRun | undefined) {
  if (!run?.planID) return
  const runs = [...(session.directorRuns ?? [])]
  const index = runs.findIndex((item) => item.planID === run.planID)
  if (index === -1) runs.push(run)
  else runs[index] = run
  session.directorRuns = runs
}

function ensureSession(state: RuntimeState, sessionID: string): RuntimeSession {
  const existing = state.sessions[sessionID]
  if (existing) {
    const session: RuntimeSession = {
      ...existing,
      messageOrder: [...new Set(existing.messageOrder)],
      messages: { ...existing.messages },
    }
    state.sessions[sessionID] = session
    return session
  }
  const session: RuntimeSession = {
    id: sessionID,
    title: "新会话",
    status: "idle",
    messageOrder: [],
    messages: {},
    hydrated: false,
    hasMoreMessages: false,
    loadingOlderMessages: false,
  }
  state.sessions[sessionID] = session
  state.sessionOrder.push(sessionID)
  return session
}

function optimisticTimestamp() {
  return Date.now()
}

let optimisticUserSequence = 0

function ensureMessage(session: RuntimeSession, info: { id: string; role: Role; sessionID: string }): RuntimeMessage {
  const existing = session.messages[info.id]
  if (existing) {
    const message: RuntimeMessage = {
      ...existing,
      role: info.role,
      partOrder: [...existing.partOrder],
      parts: Object.fromEntries(
        Object.entries(existing.parts).map(([partID, part]) => [partID, { ...part }]),
      ) as Record<string, RuntimePart>,
      optimisticPartIDs: existing.optimisticPartIDs ? [...existing.optimisticPartIDs] : undefined,
    }
    session.messages[info.id] = message
    return message
  }

  const message: RuntimeMessage = {
    id: info.id,
    renderKey: info.id,
    role: info.role,
    sessionID: info.sessionID,
    partOrder: [],
    parts: {},
  }
  session.messages[info.id] = message
  session.messageOrder.push(info.id)
  return message
}

function ensureTextPart(
  message: RuntimeMessage,
  partID: string,
  type: "text" | "reasoning",
): RuntimeTextPart | RuntimeReasoningPart {
  const existing = message.parts[partID]
  if (
    existing &&
    (existing.type === "text" || existing.type === "reasoning") &&
    "text" in existing &&
    typeof existing.text === "string"
  ) {
    return existing
  }
  const part =
    type === "text"
      ? ({ id: partID, type, text: "", done: false } satisfies RuntimeTextPart)
      : ({ id: partID, type, text: "", done: false } satisfies RuntimeReasoningPart)
  message.parts[partID] = part
  if (!message.partOrder.includes(partID)) {
    message.partOrder.push(partID)
  }
  return part
}

function isRuntimeToolRuntimePart(part: RuntimePart | undefined): part is RuntimeToolPart {
  return Boolean(part && part.type === "tool" && "state" in part)
}

function isTerminalToolState(status: RuntimeToolPart["state"]["status"]) {
  return status === "completed" || status === "error" || status === "aborted"
}

function upsertPart(message: RuntimeMessage, part: RuntimePart) {
  const existing = message.parts[part.id]
  if (isRuntimeToolRuntimePart(existing) && isRuntimeToolRuntimePart(part)) {
    if (isTerminalToolState(existing.state.status) && !isTerminalToolState(part.state.status)) {
      return
    }
    const input = part.state.input === undefined ? existing.state.input : part.state.input
    const time = { ...existing.state.time, ...part.state.time }
    message.parts[part.id] = {
      ...existing,
      ...part,
      state: { ...existing.state, ...part.state, input, time } as RuntimeToolPart["state"],
    }
    if (!message.partOrder.includes(part.id)) message.partOrder.push(part.id)
    return
  }
  message.parts[part.id] = part
  if (!message.partOrder.includes(part.id)) {
    message.partOrder.push(part.id)
  }
}

function mapPart(part: ApiPart): RuntimePart {
  if (isApiTextPart(part)) {
    return {
      id: part.id,
      type: "text",
      text: part.text,
      done: Boolean(part.time?.end),
    }
  }
  if (isApiReasoningPart(part)) {
    return {
      id: part.id,
      type: "reasoning",
      text: part.text,
      done: Boolean(part.time?.end),
      source: part.source,
      title: part.title,
    }
  }
  if (isApiFilePart(part)) {
    const filePart: RuntimeFilePart = {
      id: part.id,
      type: "file",
      mime: part.mime,
      url: part.url,
      filename: part.filename,
    }
    return filePart
  }
  if (isApiStickerPart(part)) {
    const stickerPart: RuntimeStickerPart = {
      id: part.id,
      type: "sticker",
      stickerID: part.stickerID,
      characterID: part.characterID,
      name: part.name,
      url: part.url,
      mime: part.mime,
      alt: part.alt,
    }
    return stickerPart
  }
  if (isApiSnapshotPart(part)) {
    const snapshotPart: RuntimeSnapshotPart = {
      id: part.id,
      type: "snapshot",
      snapshot: part.snapshot,
    }
    return snapshotPart
  }
  if (isApiPatchPart(part)) {
    const patchPart: RuntimePatchPart = {
      id: part.id,
      type: "patch",
      hash: part.hash,
      files: part.files,
    }
    return patchPart
  }
  if (isApiAgentPart(part)) {
    const agentPart: RuntimeAgentPart = {
      id: part.id,
      type: "agent",
      name: part.name,
      source: part.source,
    }
    return agentPart
  }
  if (isApiCompactionPart(part)) {
    const compactionPart: RuntimeCompactionPart = {
      id: part.id,
      type: "compaction",
      auto: part.auto,
      overflow: part.overflow,
      tail_start_id: part.tail_start_id,
      firstKeptEntryId: part.firstKeptEntryId,
      summary: part.summary,
      details: part.details,
      tokensBefore: part.tokensBefore,
      tokensAfter: part.tokensAfter,
      progress: part.progress,
      eventSequence: part.eventSequence,
    }
    return compactionPart
  }
  if (isApiSubtaskPart(part)) {
    const subtaskPart: RuntimeSubtaskPart = {
      id: part.id,
      type: "subtask",
      prompt: part.prompt,
      description: part.description,
      agent: part.agent,
      command: part.command,
      model: part.model,
    }
    return subtaskPart
  }
  if (isApiRetryPart(part)) {
    const retryPart: RuntimeRetryPart = {
      id: part.id,
      type: "retry",
      attempt: part.attempt,
      error: part.error,
      time: part.time,
    }
    return retryPart
  }
  if (isApiStepStartPart(part)) {
    const stepStartPart: RuntimeStepStartPart = {
      id: part.id,
      type: "step-start",
      snapshot: part.snapshot,
    }
    return stepStartPart
  }
  if (isApiStepFinishPart(part)) {
    const stepFinishPart: RuntimeStepFinishPart = {
      id: part.id,
      type: "step-finish",
      reason: part.reason,
      snapshot: part.snapshot,
      cost: part.cost,
      tokens: part.tokens,
    }
    return stepFinishPart
  }
  if (isApiToolPart(part)) {
    const toolPart: RuntimeToolPart = {
      id: part.id,
      type: "tool",
      tool: part.tool,
      state: part.state,
    }
    return toolPart
  }
  const { id, type, ...raw } = part
  const unknownPart: RuntimeUnknownPart = {
    id,
    type,
    raw,
  }
  return unknownPart
}

function applyMessageInfo(message: RuntimeMessage, info: ApiMessageInfo) {
  message.role = info.role
  message.turnID = info.turnID ?? message.turnID
  message.kind = "kind" in info ? info.kind : undefined
  message.createdAt = info.time.created
  if (info.role === "assistant") {
    message.completedAt = info.time.completed
    message.turnTiming = info.turnTiming ?? message.turnTiming
    message.runID = info.runID ?? info.turnID ?? message.runID
    message.modelID = info.modelID
    message.providerID = info.providerID
    message.speaker = info.speaker
    message.orchestration = info.orchestration
    message.error = info.error || undefined
    message.completionState = info.completionState
    message.coordinationBatchID = info.coordinationBatchID
  } else {
    message.error = undefined
    message.deliveryState = undefined
  }
  message.localOnly = false
}

function replaceSessionMessages(session: RuntimeSession, messages: ApiMessage[]) {
  messages = messages.filter(item => !session.deletedMessageIds?.includes(item.info.id))
  const localMessages = session.messageOrder
    .map((messageID) => session.messages[messageID])
    .filter((message): message is RuntimeMessage => Boolean(message?.localOnly && message.role === "user"))
  session.messages = {}
  session.messageOrder = []
  for (const item of messages) {
    const message = ensureMessage(session, {
      id: item.info.id,
      role: item.info.role,
      sessionID: session.id,
    })
    applyMessageInfo(message, item.info)
    if (message.role === "assistant" && message.speaker?.avatarUrl) session.sidebarAvatarUrl = message.speaker.avatarUrl
    for (const part of item.parts) {
      upsertPart(message, mapPart(part))
    }
  }
  for (const message of localMessages) {
    if (session.messages[message.id]) continue
    session.messages[message.id] = message
    session.messageOrder.push(message.id)
  }
  reconcileOptimisticUsers(session)
  session.hydrated = true
}

function prependMessagesToSession(session: RuntimeSession, messages: ApiMessage[]) {
  messages = messages.filter(item => !session.deletedMessageIds?.includes(item.info.id))
  const previousOrder = [...session.messageOrder]
  for (const item of messages) {
    const message = ensureMessage(session, {
      id: item.info.id,
      role: item.info.role,
      sessionID: session.id,
    })
    applyMessageInfo(message, item.info)
    for (const part of item.parts) upsertPart(message, mapPart(part))
  }
  const olderIDs = messages.map((item) => item.info.id)
  session.messageOrder = [...olderIDs, ...previousOrder.filter((id) => !olderIDs.includes(id))]
}

function userMessageSignature(message: RuntimeMessage) {
  if (message.role !== "user") return
  const text = message.partOrder
    .map((partID) => message.parts[partID])
    .filter((part): part is RuntimeTextPart => Boolean(part && part.type === "text"))
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join("\n")
    .trim()
  const images = message.partOrder
    .map((partID) => message.parts[partID])
    .filter((part): part is RuntimeFilePart =>
      Boolean(
        part &&
          part.type === "file" &&
          "mime" in part &&
          typeof part.mime === "string" &&
          "url" in part &&
          typeof part.url === "string",
      ),
    )
    .map((part) => `${part.filename ?? ""}:${part.mime}`)

  if (!text && images.length === 0) return
  return `${text}||${images.join("|")}`
}

function removeMessage(session: RuntimeSession, messageID: string) {
  delete session.messages[messageID]
  session.messageOrder = session.messageOrder.filter((id) => id !== messageID)
}

function markTurnInputFailed(message: RuntimeMessage, error: string) {
  message.deliveryState = "failed"
  message.error = { name: "TurnExecutionError", message: error }
}

function reconcileOptimisticUsers(session: RuntimeSession) {
  const serverUsers = session.messageOrder
    .map((messageID) => session.messages[messageID])
    .filter((message): message is RuntimeMessage => Boolean(message && !message.localOnly && message.role === "user" && !isSteerMessage(message.id)))
  const serverBySignature = new Map<string, RuntimeMessage[]>()

  for (const message of serverUsers) {
    const signature = userMessageSignature(message)
    if (!signature) continue
    const matches = serverBySignature.get(signature) ?? []
    matches.push(message)
    serverBySignature.set(signature, matches)
  }

  if (serverUsers.length === 0) return
  const consumedServerIDs = new Set<string>()

  for (const messageID of [...session.messageOrder]) {
    const message = session.messages[messageID]
    if (!message?.localOnly || message.role !== "user" || message.deliveryState === "failed" || isSteerMessage(message.id)) continue
    const exactServer = message.turnID
      ? serverUsers.find((candidate) => candidate.turnID === message.turnID && !consumedServerIDs.has(candidate.id))
      : undefined
    const signature = userMessageSignature(message)
    if (!exactServer && (!signature || message.turnID)) continue
    const matches = signature ? serverBySignature.get(signature) : undefined
    const serverIndex = exactServer ? -1 : matches?.findIndex((candidate) =>
      !consumedServerIDs.has(candidate.id) && (
        typeof candidate.createdAt !== "number" ||
        typeof message.createdAt !== "number" ||
        Math.abs(candidate.createdAt - message.createdAt) < 30_000
      ),
    ) ?? -1
    const serverMessage = exactServer ?? (serverIndex >= 0 ? matches?.[serverIndex] : undefined)
    if (!serverMessage) continue
    consumedServerIDs.add(serverMessage.id)
    const mutableServerMessage = ensureMessage(session, {
      id: serverMessage.id,
      role: serverMessage.role,
      sessionID: serverMessage.sessionID,
    })
    mutableServerMessage.renderKey = message.renderKey ?? message.id
    removeMessage(session, messageID)
  }
}

function removeOptimisticMatch(session: RuntimeSession, serverMessageID: string, text: string) {
  if (isSteerMessage(serverMessageID)) return
  const normalized = text.trim()
  if (!normalized) return
  for (const messageID of session.messageOrder) {
    if (messageID === serverMessageID) continue
    const message = session.messages[messageID]
    if (!message?.localOnly || message.role !== "user" || message.deliveryState === "failed" || isSteerMessage(message.id)) continue
    const content = message.partOrder
      .map((partID) => message.parts[partID])
      .filter((part): part is RuntimeTextPart => Boolean(part && part.type === "text"))
      .map((part) => part.text)
      .join("\n")
      .trim()
    if (content !== normalized) continue
    removeMessage(session, messageID)
    return
  }
}

function applyPartUpdate(state: RuntimeState, part: ApiPart) {
  const session = ensureSession(state, part.sessionID)
  if (session.deletedMessageIds?.includes(part.messageID)) return
  const message = ensureMessage(session, {
    id: part.messageID,
    role: session.messages[part.messageID]?.role ?? "assistant",
    sessionID: part.sessionID,
  })
  if (message.role === "user" && message.optimisticPartIDs?.length) {
    const optimisticPartIDs = new Set(message.optimisticPartIDs)
    message.partOrder = message.partOrder.filter((partID) => !optimisticPartIDs.has(partID))
    for (const partID of optimisticPartIDs) delete message.parts[partID]
    message.optimisticPartIDs = undefined
  }
  const mapped = mapPart(part)
  upsertPart(message, mapped)
  if ((isApiTextPart(part) || isApiReasoningPart(part)) && message.role === "user") {
    removeOptimisticMatch(session, message.id, part.text)
  }
}

function applyPartDelta(state: RuntimeState, event: Extract<ApiEvent, { type: "message.part.delta" }>) {
  const session = ensureSession(state, event.properties.sessionID)
  if (session.deletedMessageIds?.includes(event.properties.messageID)) return
  const message = ensureMessage(session, {
    id: event.properties.messageID,
    role: session.messages[event.properties.messageID]?.role ?? "assistant",
    sessionID: event.properties.sessionID,
  })
  const existing = message.parts[event.properties.partID]
  const partType =
    existing?.type === "reasoning" || event.properties.partType === "reasoning" ? "reasoning" : "text"
  const part = ensureTextPart(message, event.properties.partID, partType)
  const baseLength = event.properties.baseLength
  const targetText = event.properties.targetText
  const canAppend =
    typeof baseLength !== "number" ||
    (part.text.length === baseLength &&
      (typeof targetText !== "string" || targetText.startsWith(part.text + event.properties.delta)))

  if (canAppend) {
    part.text += event.properties.delta
    if (typeof targetText === "string" && part.text !== targetText) {
      part.text = targetText
    }
  } else if (typeof targetText === "string") {
    part.text = targetText
  }
  part.done = Boolean(event.properties.time?.end)
  if (part.type === "reasoning") {
    part.source = event.properties.source
    part.title = event.properties.title
  }
  if (part.type === "text" && message.role === "user") {
    removeOptimisticMatch(session, message.id, part.text)
  }
}

function isSessionEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "session.created" | "session.updated" }> {
  return (
    (event.type === "session.created" || event.type === "session.updated") &&
    !!event.properties &&
    typeof (event.properties as { info?: unknown }).info === "object"
  )
}

function isMessageUpdatedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.updated" }> {
  return event.type === "message.updated" && !!event.properties && typeof event.properties.sessionID === "string"
}

function isMessagePartUpdatedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.part.updated" }> {
  return (
    event.type === "message.part.updated" &&
    !!event.properties &&
    typeof (event.properties as { part?: unknown }).part === "object"
  )
}

function isMessagePartDeltaEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.part.delta" }> {
  return (
    event.type === "message.part.delta" &&
    !!event.properties &&
    typeof (
      event.properties as {
        sessionID?: unknown
        messageID?: unknown
        partID?: unknown
        field?: unknown
        delta?: unknown
      }
    ).sessionID === "string" &&
    typeof (event.properties as { messageID?: unknown }).messageID === "string" &&
    typeof (event.properties as { partID?: unknown }).partID === "string" &&
    typeof (event.properties as { field?: unknown }).field === "string" &&
    typeof (event.properties as { delta?: unknown }).delta === "string"
  )
}

function isMessagePartRemovedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.part.removed" }> {
  return (
    event.type === "message.part.removed" &&
    !!event.properties &&
    typeof (event.properties as { sessionID?: unknown; messageID?: unknown; partID?: unknown }).sessionID ===
      "string" &&
    typeof (event.properties as { messageID?: unknown }).messageID === "string" &&
    typeof (event.properties as { partID?: unknown }).partID === "string"
  )
}

function isMessageRemovedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.removed" }> {
  return event.type === "message.removed" && typeof event.properties?.sessionID === "string" &&
    typeof event.properties.messageID === "string"
}

function isSessionTitleUpdatedEvent(event: ApiEvent): event is ApiEvent & {
  type: "session.title_updated"
  properties: { sessionID: string; title: string; updatedAt: number }
} {
  return event.type === "session.title_updated" &&
    typeof event.properties?.sessionID === "string" &&
    typeof event.properties.title === "string"
}

function isSessionParticipantsUpdatedEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "session.participants_updated" }> {
  return event.type === "session.participants_updated" &&
    typeof event.properties?.sessionID === "string" &&
    Array.isArray(event.properties.participants)
}

function isSessionAssistantHandoffEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "session.assistant_handoff" }> {
  return event.type === "session.assistant_handoff" &&
    typeof event.properties?.sessionID === "string" &&
    typeof event.properties.status === "string" &&
    ["scheduled", "completed", "failed"].includes(event.properties.status)
}

function isMessageStreamResetEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "message.stream_reset" }> {
  return (
    event.type === "message.stream_reset" &&
    !!event.properties &&
    typeof (event.properties as { sessionID?: unknown }).sessionID === "string" &&
    typeof (event.properties as { messageID?: unknown }).messageID === "string"
  )
}

function isSessionStatusEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "session.status" }> {
  return event.type === "session.status" && !!event.properties && typeof event.properties.sessionID === "string"
}

function isCompanionDirectorStartedEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "companion.director.started" }> {
  return event.type === "companion.director.started" && typeof event.properties.sessionID === "string"
}

function isCompanionPlanEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "companion.plan" }> {
  return (
    event.type === "companion.plan" &&
    typeof event.properties.sessionID === "string" &&
    Array.isArray(event.properties.beats)
  )
}

function isCompanionSpeakerEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "companion.speaker.started" | "companion.speaker.finished" }> {
  return (
    (event.type === "companion.speaker.started" || event.type === "companion.speaker.finished") &&
    typeof event.properties.sessionID === "string" &&
    typeof event.properties.beatIndex === "number"
  )
}

function sessionContextUsageFromEvent(event: ApiEvent): {
  sessionID: string
  contextTokens: number
  tokenBreakdown: import("../types").TokenBreakdown
} | undefined {
  if (event.type !== "session.context_usage") return undefined
  const properties = event.properties as Record<string, unknown> | undefined
  if (
    typeof properties?.sessionID !== "string" ||
    typeof properties.contextTokens !== "number" ||
    !Number.isFinite(properties.contextTokens) ||
    !properties.tokenBreakdown ||
    typeof properties.tokenBreakdown !== "object"
  ) return undefined
  return {
    sessionID: properties.sessionID,
    contextTokens: Math.max(0, properties.contextTokens),
    tokenBreakdown: properties.tokenBreakdown as import("../types").TokenBreakdown,
  }
}

function isCompanionDirectorFinishedEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "companion.director.completed" | "companion.director.failed" }> {
  return (
    (event.type === "companion.director.completed" || event.type === "companion.director.failed") &&
    typeof event.properties.sessionID === "string" &&
    typeof event.properties.planID === "string"
  )
}

function isSessionErrorEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "session.error" }> {
  return event.type === "session.error" && !!event.properties && typeof event.properties.sessionID === "string"
}

function subagentFromEvent(event: ApiEvent): { sessionID: string; agent: SubagentThread } | undefined {
  if (!event.type.startsWith("subagent.")) return undefined
  const properties = event.properties as { sessionID?: unknown; agent?: unknown } | undefined
  if (typeof properties?.sessionID !== "string" || !properties.agent || typeof properties.agent !== "object") {
    return undefined
  }
  const agent = properties.agent as Partial<SubagentThread>
  if (typeof agent.id !== "string" || typeof agent.agentPath !== "string" || typeof agent.status !== "string") {
    return undefined
  }
  return { sessionID: properties.sessionID, agent: agent as SubagentThread }
}

function coordinationBatchFromEvent(
  event: ApiEvent,
): { sessionID: string; batch: CoordinationBatch } | undefined {
  if (!event.type.startsWith("subagent.batch.")) return undefined
  const properties = event.properties as Record<string, unknown> | undefined
  if (typeof properties?.sessionID !== "string" || typeof properties.batchID !== "string") return undefined
  const status = typeof properties.status === "string" ? properties.status : "collecting"
  if (!["collecting", "ready", "aggregating", "aggregation_failed", "completed", "cancelled"].includes(status)) {
    return undefined
  }
  return {
    sessionID: properties.sessionID,
    batch: {
      batchID: properties.batchID,
      status: status as CoordinationBatch["status"],
      requiredTotal: Number(properties.requiredTotal ?? 0),
      requiredTerminal: Number(properties.requiredTerminal ?? 0),
      optionalTotal: Number(properties.optionalTotal ?? 0),
      objectiveEpoch: Number(properties.objectiveEpoch ?? 0),
      updatedAt: typeof properties.updatedAt === "number" ? properties.updatedAt : undefined,
    },
  }
}

function upsertCoordinationBatch(
  current: CoordinationBatch[] | undefined,
  batch: CoordinationBatch,
): CoordinationBatch[] {
  const batches = [...(current ?? [])]
  const index = batches.findIndex((item) => item.batchID === batch.batchID)
  if (index >= 0) batches[index] = { ...batches[index], ...batch }
  else batches.push(batch)
  return batches.sort((left, right) => (left.updatedAt ?? 0) - (right.updatedAt ?? 0))
}

function isPermissionAskedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "permission.asked" }> {
  return event.type === "permission.asked" && !!event.properties && typeof event.properties.sessionID === "string"
}

function isPermissionRepliedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "permission.replied" }> {
  return (
    event.type === "permission.replied" &&
    !!event.properties &&
    typeof event.properties.sessionID === "string" &&
    typeof event.properties.requestID === "string"
  )
}

function isQuestionAskedEvent(event: ApiEvent): event is Extract<ApiEvent, { type: "question.asked" }> {
  return event.type === "question.asked" && !!event.properties && typeof event.properties.sessionID === "string"
}

function isQuestionResolvedEvent(
  event: ApiEvent,
): event is Extract<ApiEvent, { type: "question.replied" | "question.rejected" }> {
  return (
    (event.type === "question.replied" || event.type === "question.rejected") &&
    !!event.properties &&
    typeof event.properties.sessionID === "string" &&
    typeof event.properties.requestID === "string"
  )
}

function applyMessageUpdate(state: RuntimeState, sessionID: string, info: ApiMessageInfo) {
  const session = ensureSession(state, sessionID)
  if (session.deletedMessageIds?.includes(info.id)) return
  const existing = session.messages[info.id]
  const optimisticUser = info.role === "user"
    ? isSteerMessage(info.id)
      ? existing?.localOnly ? existing : undefined
      : findOptimisticUserHandoff(session.messageOrder, session.messages, info.time.created, info.turnID)
    : undefined
  const message = ensureMessage(session, {
    id: info.id,
    role: info.role,
    sessionID,
  })
  if (optimisticUser) {
    message.renderKey = optimisticUser.renderKey ?? optimisticUser.id
    message.partOrder = [...optimisticUser.partOrder]
    message.parts = { ...optimisticUser.parts }
    message.optimisticPartIDs = [...optimisticUser.partOrder]
    if (optimisticUser.id !== message.id) removeMessage(session, optimisticUser.id)
  }
  applyMessageInfo(message, info)
  if (message.role === "assistant" && message.speaker?.avatarUrl) session.sidebarAvatarUrl = message.speaker.avatarUrl
  const completedAt = "completed" in info.time ? info.time.completed : undefined
  session.updatedAt = Math.max(session.updatedAt ?? 0, completedAt ?? info.time.created)
  sortSessionsByActivity(state)
}

function createOptimisticUserMessage(action: LocalUserMessageAction): RuntimeMessage {
  const message: RuntimeMessage = {
    id: action.messageID,
    renderKey: `user-turn-${action.messageID}`,
    sessionID: action.sessionID,
    role: "user",
    createdAt: action.createdAt,
    localOnly: true,
    deliveryState: "sending",
    partOrder: [],
    parts: {},
  }

  if (action.content.trim()) {
    const textPart: RuntimeTextPart = {
      id: `${action.messageID}-text`,
      type: "text",
      text: action.content.trim(),
      done: true,
    }
    upsertPart(message, textPart)
  }

  action.attachments.forEach((attachment, index) => {
    const filePart: RuntimeFilePart = {
      id: `${action.messageID}-file-${index}`,
      type: "file",
      mime: attachment.mime,
      url: attachment.url,
      filename: attachment.filename ?? `attachment-${index + 1}`,
    }
    upsertPart(message, filePart)
  })

  return message
}

export function runtimeReducer(state: RuntimeState, action: RuntimeAction): RuntimeState {
  if (action.type === "pruneHistories") return pruneSessionHistories(state)
  const next = reduceRuntimeState(state, action)
  if (next === state) return state
  if (action.type !== "event") {
    const departed = state.activeSessionId !== next.activeSessionId ? state.activeSessionId : undefined
    return pruneSessionHistories(next, Date.now(), departed)
  }
  const event = action.event
  const settled = isSessionStatusEvent(event) && event.properties.status.type === "idle"
    || isMessageUpdatedEvent(event) && "completed" in event.properties.info.time && Boolean(event.properties.info.time.completed)
  return settled ? pruneSessionHistories(next) : next
}

function reduceRuntimeState(state: RuntimeState, action: RuntimeAction): RuntimeState {
  if (action.type === "historyBrowsing" && state.sessions[action.sessionID]?.historyBrowsing === action.browsing) return state
  if (action.type === "reset") {
    return {
      sessions: {},
      sessionOrder: [],
      permissions: {},
      permissionOrder: [],
      questions: {},
      questionOrder: [],
      activeSessionId: undefined,
      connectionState: "connecting",
      connectionError: undefined,
    }
  }

  // The global SSE stream also carries connector notifications, tool catalog
  // changes and other events that this reducer does not project into chat
  // state. Returning the existing object is important: cloning state for an
  // ignored event invalidates every selector and makes the full message
  // history render again.
  if (action.type === "event" && !isRuntimeStateEvent(action.event)) {
    return state
  }

  const next: RuntimeState = {
    ...state,
    sessions: { ...state.sessions },
    sessionOrder: [...state.sessionOrder],
    permissions: { ...state.permissions },
    permissionOrder: [...state.permissionOrder],
    questions: { ...state.questions },
    questionOrder: [...state.questionOrder],
  }

  switch (action.type) {
    case "invalidateInactiveSessions": {
      for (const [id, session] of Object.entries(next.sessions)) {
        if (id !== next.activeSessionId) next.sessions[id] = { ...session, hydrated: false }
      }
      return next
    }

    case "hydrateSessions": {
      for (const session of action.sessions) {
        upsertSession(next, session)
      }
      if (action.autoSelectFirst !== false && !next.activeSessionId && next.sessionOrder[0]) {
        next.activeSessionId = next.sessionOrder[0]
      }
      if (next.connectionState === "connecting") {
        next.connectionState = "connected"
      }
      next.connectionError = undefined
      return next
    }

    case "hydrateMessages": {
      const session = ensureSession(next, action.sessionID)
      replaceSessionMessages(session, action.messages)
      if (action.directorRuns) {
        session.directorRuns = action.directorRuns
        if (session.directorRun?.status !== "planning") {
          session.directorRun = latestCompanionDirectorRun(action.directorRuns)
        }
      }
      session.hasMoreMessages = action.hasMore
      session.messageCursor = action.nextCursor ?? undefined
      session.historyLastUsed = Date.now()
      session.historyBrowsing = false
      session.updatedAt = Math.max(
        session.updatedAt ?? 0,
        ...action.messages.map((message) => message.info.time.created),
      )
      next.connectionError = undefined
      return next
    }

    case "prependMessages": {
      const session = ensureSession(next, action.sessionID)
      prependMessagesToSession(session, action.messages)
      if (action.directorRuns) session.directorRuns = prependCompanionDirectorRuns(session.directorRuns, action.directorRuns)
      session.hasMoreMessages = action.hasMore
      session.messageCursor = action.nextCursor ?? undefined
      session.loadingOlderMessages = false
      session.historyBrowsing = true
      session.historyLastUsed = Date.now()
      return next
    }

    case "loadingOlderMessages": {
      const session = ensureSession(next, action.sessionID)
      session.loadingOlderMessages = action.loading
      return next
    }

    case "hydratePermissions":
      replacePermissions(next, action.permissions)
      return next

    case "hydrateQuestions":
      replaceQuestions(next, action.questions)
      return next

    case "resolveQuestion":
      removeQuestion(next, action.requestID)
      return next

    case "historyBrowsing": {
      const session = ensureSession(next, action.sessionID)
      session.historyBrowsing = action.browsing
      return next
    }

    case "setActiveSession":
      next.activeSessionId = action.sessionID
      if (action.sessionID && next.sessions[action.sessionID]) {
        next.sessions[action.sessionID] = { ...next.sessions[action.sessionID], historyLastUsed: Date.now() }
      }
      return next

    case "setSessionStatus": {
      if (action.expectedSession && state.sessions[action.sessionID] !== action.expectedSession) return state
      const session = ensureSession(next, action.sessionID)
      session.status = action.status
      if (action.status === "idle") delete session.activeTurnID
      return next
    }

    case "removeSession": {
      removeSessionState(next, action.sessionID)
      return next
    }

    case "localUserMessage": {
      const session = ensureSession(next, action.sessionID)
      const message = createOptimisticUserMessage(action)
      session.messages = { ...session.messages, [message.id]: message }
      session.messageOrder = [...session.messageOrder, message.id]
      session.updatedAt = message.createdAt
      sortSessionsByActivity(next)
      session.error = undefined
      delete session.errorTurnID
      if (!action.followUp) {
        session.status = "busy"
        const participantCount = session.participants?.length ?? 0
        session.directorRun = directorRunForLocalPrompt(participantCount, message.id)
      }
      next.connectionError = undefined
      return next
    }

    case "localUserMessageAccepted": {
      const existingSession = next.sessions[action.sessionID]
      const session = existingSession ? ensureSession(next, action.sessionID) : undefined
      const existingMessage = session?.messages[action.messageID]
      const message = existingMessage
        ? ensureMessage(session!, {
            id: existingMessage.id,
            role: existingMessage.role,
            sessionID: existingMessage.sessionID,
          })
        : undefined
      if (message?.localOnly && message.deliveryState === "sending") {
        message.deliveryState = "queued"
        message.turnID = action.turnID
        if (session && action.turnID && !isSteerMessage(action.messageID)) reconcileOptimisticUsers(session)
        if (session?.messages[message.id] === message && action.turnID && session.errorTurnID === action.turnID && session.error) {
          markTurnInputFailed(message, session.error)
        }
      }
      return next
    }

    case "localUserMessageFailed": {
      const existingSession = next.sessions[action.sessionID]
      const session = existingSession ? ensureSession(next, action.sessionID) : undefined
      const existingMessage = session?.messages[action.messageID]
      const message = existingMessage
        ? ensureMessage(session!, {
            id: existingMessage.id,
            role: existingMessage.role,
            sessionID: existingMessage.sessionID,
          })
        : undefined
      if (message?.localOnly) {
        message.deliveryState = "failed"
        message.error = { name: "MessageSendError", message: action.error }
      }
      if (session && !action.followUp) {
        session.status = "idle"
      }
      return next
    }

    case "connectionError":
      next.connectionError = action.error
      return next

    case "connectionState":
      next.connectionState = action.state
      if (action.state === "connected") {
        next.connectionError = undefined
      }
      return next

    case "event": {
      const event = action.event
      if (event.type === "message.steer_failed" && typeof event.properties?.sessionID === "string" && typeof event.properties.messageID === "string") {
        return runtimeReducer(state, failLocalUserMessage(event.properties.sessionID, event.properties.messageID,
          "本轮未取用这条插话。", { followUp: true }))
      }
      if (event.type === "session.deleted" && typeof event.properties?.sessionID === "string") {
        removeSessionState(next, event.properties.sessionID)
        return next
      }
      const batchUpdate = coordinationBatchFromEvent(event)
      if (batchUpdate) {
        const session = ensureSession(next, batchUpdate.sessionID)
        session.coordinationBatches = upsertCoordinationBatch(
          session.coordinationBatches,
          batchUpdate.batch,
        )
        return next
      }
      const subagentUpdate = subagentFromEvent(event)
      if (subagentUpdate) {
        const session = ensureSession(next, subagentUpdate.sessionID)
        session.agentThreads = upsertSubagentThread(session.agentThreads, subagentUpdate.agent)
        return next
      }
      if (isSessionEvent(event)) {
        upsertSession(next, event.properties.info)
        return next
      }
      const project = sessionProjectEvent(event)
      if (project) {
        const session = next.sessions[project.sessionID] ? ensureSession(next, project.sessionID) : undefined
        if (session) Object.assign(session, sessionProjectState(session, project))
        return next
      }
      const archive = sessionArchiveEvent(event)
      if (archive) {
        const session = next.sessions[archive.sessionID] ? ensureSession(next, archive.sessionID) : undefined
        if (session) Object.assign(session, sessionArchiveState(session, archive.archived, archive.updatedAt))
        return next
      }
      const pin = sessionPinEvent(event)
      if (pin) {
        const session = next.sessions[pin.sessionID] ? ensureSession(next, pin.sessionID) : undefined
        if (session) {
          Object.assign(session, sessionPinState(session, pin.pinned, pin.pinUpdatedAt))
          sortSessionsByActivity(next)
        }
        return next
      }
      const contextUsage = sessionContextUsageFromEvent(event)
      if (contextUsage) {
        const session = ensureSession(next, contextUsage.sessionID)
        session.contextTokens = contextUsage.contextTokens
        session.tokenBreakdown = contextUsage.tokenBreakdown
        return next
      }
      if (isSessionTitleUpdatedEvent(event)) {
        const session = next.sessions[event.properties.sessionID]
          ? ensureSession(next, event.properties.sessionID)
          : undefined
        if (session) {
          session.title = event.properties.title
          session.updatedAt = Math.max(session.updatedAt ?? 0, Number(event.properties.updatedAt ?? Date.now()))
        }
        return next
      }
      if (isSessionParticipantsUpdatedEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.participants = [...event.properties.participants]
        session.mode = session.participants.length > 1 ? "companion" : "solo"
        session.updatedAt = Math.max(
          session.updatedAt ?? 0,
          event.properties.updatedAt ?? Date.now(),
        )
        return next
      }
      if (isSessionAssistantHandoffEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.assistantHandoff = {
          status: event.properties.status,
          jobID: event.properties.jobID,
          actorId: event.properties.actorId,
          participant: event.properties.participant,
          error: event.properties.error,
          updatedAt: event.properties.updatedAt,
        }
        if (event.properties.status === "completed" && event.properties.participant) {
          session.participants = [event.properties.participant]
          session.mode = "solo"
          session.error = undefined
        }
        return next
      }
      if (isMessageUpdatedEvent(event)) {
        applyMessageUpdate(next, event.properties.sessionID, event.properties.info)
        if (
          event.properties.info.role === "assistant" &&
          event.properties.info.time.completed &&
          !event.properties.info.error
        ) {
          next.sessions[event.properties.sessionID].error = undefined
        }
        return next
      }
      if (isMessageRemovedEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        if (event.properties.deleted) session.deletedMessageIds = [...new Set([...(session.deletedMessageIds ?? []), event.properties.messageID])]
        removeMessage(session, event.properties.messageID)
        return next
      }
      if (isMessagePartUpdatedEvent(event)) {
        applyPartUpdate(next, event.properties.part)
        return next
      }
      if (isMessagePartDeltaEvent(event) && event.properties.field === "text") {
        applyPartDelta(next, event)
        return next
      }
      if (isMessagePartRemovedEvent(event)) {
        const session = next.sessions[event.properties.sessionID]
          ? ensureSession(next, event.properties.sessionID)
          : undefined
        const existingMessage = session?.messages[event.properties.messageID]
        const message = existingMessage
          ? ensureMessage(session!, {
              id: existingMessage.id,
              role: existingMessage.role,
              sessionID: existingMessage.sessionID,
            })
          : undefined
        if (message) {
          const { [event.properties.partID]: _removed, ...rest } = message.parts
          message.parts = rest
          message.partOrder = message.partOrder.filter((partID) => partID !== event.properties.partID)
        }
        return next
      }
      if (isMessageStreamResetEvent(event)) {
        const session = next.sessions[event.properties.sessionID]
          ? ensureSession(next, event.properties.sessionID)
          : undefined
        const existingMessage = session?.messages[event.properties.messageID]
        const message = existingMessage
          ? ensureMessage(session!, {
              id: existingMessage.id,
              role: existingMessage.role,
              sessionID: existingMessage.sessionID,
            })
          : undefined
        if (message) {
          message.speechEpoch = (message.speechEpoch ?? 0) + 1
          message.speechResetReason = event.properties.reason
          message.parts = {}
          message.partOrder = []
          message.optimisticPartIDs = []
        }
        return next
      }
      if (isCompanionDirectorStartedEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.directorRun = startCompanionDirectorRun(
          event.properties.participantCount,
          event.properties.userMessageID,
        )
        return next
      }
      if (isCompanionPlanEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.directorRun = setCompanionDirectorPlan({
          planID: event.properties.planID,
          userMessageID: event.properties.userMessageID,
          source: event.properties.source,
          diagnostic: event.properties.diagnostic,
          scene: event.properties.scene,
          execution: event.properties.execution,
          beats: event.properties.beats,
          participantCount: session.participants?.length,
        })
        upsertDirectorRun(session, session.directorRun)
        return next
      }
      if (isCompanionSpeakerEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.directorRun = applyCompanionSpeakerEvent(session.directorRun, {
          planID: event.properties.planID,
          beatIndex: event.properties.beatIndex,
          phase: event.type === "companion.speaker.started" ? "started" : "finished",
        })
        upsertDirectorRun(session, session.directorRun)
        return next
      }
      if (isCompanionDirectorFinishedEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        const current = session.directorRun?.planID === event.properties.planID
          ? session.directorRun
          : session.directorRuns?.find((run) => run.planID === event.properties.planID)
        if (current) {
          session.directorRun = {
            ...current,
            status: event.type === "companion.director.completed" ? "completed" : "failed",
            activeBeatIndex: undefined,
            completedBeatIndexes: event.properties.completedBeatIndexes ?? current.completedBeatIndexes,
            error: event.properties.error ?? current.error,
            updatedAt: Date.now(),
          }
          upsertDirectorRun(session, session.directorRun)
        }
        return next
      }
      if (isSessionStatusEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        const statusDetail = event.properties.status
        const status = statusDetail.type
        session.status = status === "busy" || status === "retry" || status === "stopping" ? status : "idle"
        if (status === "retry") {
          const attempt = Number(statusDetail.attempt)
          const maxAttempts = Number(statusDetail.maxAttempts)
          if (Number.isSafeInteger(attempt) && attempt > 0 && Number.isSafeInteger(maxAttempts) && maxAttempts > 0) {
            const delayMs = Number(statusDetail.delayMs)
            session.modelRetry = {
              attempt,
              maxAttempts,
              ...(Number.isFinite(delayMs) && delayMs >= 0 ? { delayMs } : {}),
              ...(typeof statusDetail.errorMessage === "string" ? { errorMessage: statusDetail.errorMessage } : {}),
            }
          }
        } else if (statusDetail.retryFinished === true || session.status === "idle") {
          delete session.modelRetry
        }
        if (session.status === "idle") {
          delete session.activeTurnID
          session.directorRun = completeCompanionDirectorRun(session.directorRun)
          upsertDirectorRun(session, session.directorRun)
        }
        return next
      }
      if (isTurnTimingEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        applyTurnTiming(session, event)
        if (event.properties.timing.completedAt !== undefined && session.activeTurnID === event.properties.turnID) delete session.activeTurnID
        else if (event.properties.timing.startedAt !== undefined && event.properties.timing.completedAt === undefined) session.activeTurnID = event.properties.turnID
        return next
      }
      if (isSessionErrorEvent(event)) {
        const session = ensureSession(next, event.properties.sessionID)
        session.error =
          event.properties.error?.data?.message ?? event.properties.error?.message ?? event.properties.error?.name
        const turnID = event.properties.turnID
        if (turnID && session.error) {
          session.errorTurnID = turnID
          const messageID = session.messageOrder.find(id => {
            const message = session.messages[id]
            return message?.localOnly && message.role === "user" && message.turnID === turnID && !isSteerMessage(id)
          })
          if (messageID) markTurnInputFailed(ensureMessage(session, { id: messageID, role: "user", sessionID: session.id }), session.error)
        } else delete session.errorTurnID
        return next
      }
      if (isPermissionAskedEvent(event)) {
        upsertPermission(next, event.properties)
        return next
      }
      if (isPermissionRepliedEvent(event)) {
        removePermission(next, event.properties.requestID)
        return next
      }
      if (isQuestionAskedEvent(event)) {
        upsertQuestion(next, event.properties)
        return next
      }
      if (isQuestionResolvedEvent(event)) {
        removeQuestion(next, event.properties.requestID)
        return next
      }
      return next
    }

    default:
      return next
  }
}

function isRuntimeStateEvent(event: ApiEvent): boolean {
  if (isTurnTimingEvent(event)) return true
  if (event.type === "message.steer_failed") return true
  if (event.type === "session.deleted" && typeof event.properties?.sessionID === "string") return true
  if (coordinationBatchFromEvent(event)) return true
  if (subagentFromEvent(event)) return true
  if (sessionContextUsageFromEvent(event)) return true
  return (
    isSessionEvent(event) ||
    isSessionTitleUpdatedEvent(event) ||
    sessionArchiveEvent(event) !== undefined ||
    sessionPinEvent(event) !== undefined ||
    sessionProjectEvent(event) !== undefined ||
    isSessionParticipantsUpdatedEvent(event) ||
    isSessionAssistantHandoffEvent(event) ||
    isMessageUpdatedEvent(event) ||
    isMessagePartUpdatedEvent(event) ||
    isMessagePartDeltaEvent(event) ||
    isMessagePartRemovedEvent(event) ||
    isMessageRemovedEvent(event) ||
    isMessageStreamResetEvent(event) ||
    isCompanionDirectorStartedEvent(event) ||
    isCompanionPlanEvent(event) ||
    isCompanionSpeakerEvent(event) ||
    isCompanionDirectorFinishedEvent(event) ||
    isSessionStatusEvent(event) ||
    isSessionErrorEvent(event) ||
    isPermissionAskedEvent(event) ||
    isPermissionRepliedEvent(event) ||
    isQuestionAskedEvent(event) ||
    isQuestionResolvedEvent(event)
  )
}

export function hydrateSessionMessages(sessionID: string, page: import("./agent-client").MessagePage): RuntimeAction {
  return {
    type: "hydrateMessages",
    sessionID,
    messages: page.items,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
    directorRuns: page.directorRuns,
  }
}

export function prependSessionMessages(sessionID: string, page: import("./agent-client").MessagePage): RuntimeAction {
  return { type: "prependMessages", sessionID, messages: page.items, hasMore: page.hasMore, nextCursor: page.nextCursor, directorRuns: page.directorRuns }
}

export function setLoadingOlderMessages(sessionID: string, loading: boolean): RuntimeAction {
  return { type: "loadingOlderMessages", sessionID, loading }
}

export function hydrateSessionList(sessions: ApiSession[], autoSelectFirst = true): RuntimeAction {
  return { type: "hydrateSessions", sessions, ...(autoSelectFirst ? {} : { autoSelectFirst: false }) }
}

export function invalidateInactiveSessions(): RuntimeAction {
  return { type: "invalidateInactiveSessions" }
}

export function hydratePendingPermissions(permissions: PendingPermission[]): RuntimeAction {
  return { type: "hydratePermissions", permissions }
}

export function hydratePendingQuestions(questions: PendingQuestion[]): RuntimeAction {
  return { type: "hydrateQuestions", questions }
}

export function setActiveSession(sessionID?: string): RuntimeAction {
  return { type: "setActiveSession", sessionID }
}

export function setSessionStatus(sessionID: string, status: RuntimeSession["status"], expectedSession?: RuntimeSession): RuntimeAction {
  return { type: "setSessionStatus", sessionID, status, ...(expectedSession ? { expectedSession } : {}) }
}

export function removeSession(sessionID: string): RuntimeAction {
  return { type: "removeSession", sessionID }
}

export function pushLocalUserMessage(
  sessionID: string,
  content: string,
  attachments: PromptAttachment[],
  options: { followUp?: boolean; createdAt?: number; clientUserMessageId?: string } = {},
): LocalUserMessageAction {
  const createdAt = options.createdAt ?? optimisticTimestamp()
  optimisticUserSequence += 1
  return {
    type: "localUserMessage",
    sessionID,
    messageID: options.clientUserMessageId ? `signal:${options.clientUserMessageId}` : `local-user-${createdAt}-${optimisticUserSequence}`,
    createdAt,
    content,
    attachments,
    followUp: options.followUp ?? false,
  }
}

export function acceptLocalUserMessage(sessionID: string, messageID: string, turnID?: string): RuntimeAction {
  return { type: "localUserMessageAccepted", sessionID, messageID, turnID }
}

export function failLocalUserMessage(
  sessionID: string,
  messageID: string,
  error: string,
  options: { followUp?: boolean } = {},
): RuntimeAction {
  return {
    type: "localUserMessageFailed",
    sessionID,
    messageID,
    error,
    followUp: options.followUp ?? false,
  }
}

export function applyRuntimeEvent(event: ApiEvent): RuntimeAction {
  return { type: "event", event }
}

export function setConnectionError(error?: string): RuntimeAction {
  return { type: "connectionError", error }
}

export function setConnectionState(state: RuntimeState["connectionState"]): RuntimeAction {
  return { type: "connectionState", state }
}

export function resetRuntime(): RuntimeAction {
  return { type: "reset" }
}
