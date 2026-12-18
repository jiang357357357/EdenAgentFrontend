import { getStoredToken } from "./auth"
import { readTurnTiming } from "./turn-timing"
import { cancellableSpeechRequest } from "./cancellable-speech-request"
import { compactionMessage, compactionCommandMessage } from "./compaction-message"
import { stickerMessage } from "./sticker-message"
import { modelContextUsage } from "./model-context-usage"
import { EdenAgentRpcClient, type RpcCloseInfo } from "./rpc-client"
import { SessionRpcChannels, type SessionChannelStatus } from "./session-rpc-channels"
import { connectionCloseMessage } from "./connection-diagnostics"
import { uploadAttachmentBatch } from "./attachment-upload"
import { uploadBlob } from "./blob-upload"
import { initializeResultSchema, rpcNotifications } from "@eden/api"
import type { MemoInfo } from "@eden/api"
import { blobReference } from "./blob-reference"
import {
  EDEN_AGENT_TOKEN_PROTOCOL_PREFIX,
  EDEN_AGENT_WEBSOCKET_PROTOCOL,
  type AttachmentRef,
} from "../generated/eden-agent-rpc"
import { getStoredRuntimeOrigin, getRuntimeOriginRevision } from "./runtime-origin"
import type { SessionEventInput as SessionEvent } from "./session-event"
import type { ObjectUrlScope } from "./object-url-scope"
import type {
  CompanionDirectorExecution,
  CompanionDirectorScene,
  PromptAttachment,
  SubagentResult,
  SubagentStatus,
  SubagentThread,
} from "../types"
import type {
  ApiMessage,
  ApiMessageInfo,
  ApiPart,
  ApiSession,
  ApiToolPart,
  ApiToolState,
  SessionParticipant,
} from "./agent-client"

const env = (
  import.meta as unknown as {
    env?: {
      DEV?: boolean
      VITE_EDEN_AGENT_BASE_URL?: string
      VITE_EDEN_AGENT_CAPABILITY_TOKEN?: string
      VITE_EDEN_AGENT_MON_BASE_URL?: string
      VITE_EDEN_AGENT_LOCAL_BASE_URL?: string
      VITE_EDEN_AGENT_MON_CAPABILITY_TOKEN?: string
      VITE_EDEN_AGENT_LOCAL_CAPABILITY_TOKEN?: string
      VITE_EDEN_AGENT_WORKSPACE_ID?: string
    }
  }
).env

type RuntimeOrigin = "mon" | "local"
const desktopBaseUrls: Partial<Record<RuntimeOrigin, string>> = {}
const workspaceIds: Partial<Record<RuntimeOrigin, string>> = {}
const editorSessionPins = new Map<RuntimeOrigin, Map<string, Set<symbol>>>()

function currentRuntimeOrigin(): RuntimeOrigin {
  return getStoredRuntimeOrigin() ?? "mon"
}

export function agentHttpBaseUrl(origin: RuntimeOrigin = currentRuntimeOrigin()): string {
  const configured =
    origin === "local"
      ? env?.VITE_EDEN_AGENT_LOCAL_BASE_URL
      : (env?.VITE_EDEN_AGENT_MON_BASE_URL ?? env?.VITE_EDEN_AGENT_BASE_URL)
  const fallback = origin === "local" ? "http://127.0.0.1:40093" : "http://127.0.0.1:40092"
  return (configured ?? desktopBaseUrls[origin] ?? fallback).replace(/\/$/, "")
}

let client: EdenAgentRpcClient | undefined
let connection: Promise<EdenAgentRpcClient> | undefined
let connectedOrigin: "mon" | "local" | undefined
let connectingOrigin: "mon" | "local" | undefined
let connectionGeneration = 0
let connectedRevision = -1
let connectingRevision = -1
const eventListeners = new Set<(event: SessionEvent) => void>()
/** Observe the existing channels without opening another connection or retry loop. */
export function observeSessionEvents(listener: (event: SessionEvent) => void): () => void {
  eventListeners.add(listener)
  return () => { eventListeners.delete(listener) }
}
const statusListeners = new Set<(connected: boolean, error?: string) => void>()
const sessionStatusListeners = new Set<(status: SessionChannelStatus) => void>()
let sessionPool: SessionRpcChannels | undefined
let sessionPoolRevision = -1
let sessionPoolOrigin: RuntimeOrigin | undefined
function sessionChannels(): SessionRpcChannels {
  const revision = getRuntimeOriginRevision()
  if (sessionPool && (sessionPoolRevision !== revision || sessionPoolOrigin !== currentRuntimeOrigin())) { sessionPool.dispose(); sessionPool = undefined }
  if (sessionPool) return sessionPool
  sessionPoolRevision = revision
  const origin = currentRuntimeOrigin()
  sessionPoolOrigin = origin
  sessionPool = new SessionRpcChannels({
    connect: async (next, sessionId, afterSeq) => {
      const token = await capabilityToken(origin)
      if (revision !== getRuntimeOriginRevision()) throw new Error("World changed while resolving connection capability")
      const result = await next.connect(`${agentHttpBaseUrl(origin).replace(/^http/, "ws")}/rpc`, token,
        "dev", origin, origin === "mon" ? getStoredToken() ?? undefined : undefined,
        { sessionId, workspaceId: workspaceIds[origin], ...(afterSeq === undefined ? {} : { afterSeq }) })
      if (revision !== getRuntimeOriginRevision() || result.runtimeOrigin !== origin)
        throw new Error("Session runtime changed during initialization")
    },
    event: event => { if (revision === getRuntimeOriginRevision() && origin === currentRuntimeOrigin()) for (const listener of eventListeners) listener(event) },
    status: status => { if (revision === getRuntimeOriginRevision() && origin === currentRuntimeOrigin()) for (const listener of sessionStatusListeners) listener(status) },
  })
  return sessionPool
}
export function retainSessionChannels(activeSessionId?: string): void {
  sessionPool?.retain(activeSessionId, editorSessionPins.get(currentRuntimeOrigin())?.keys())
}
export function pinSessionChannel(sessionId?: string): () => void {
  if (!sessionId) return () => {}
  const origin = currentRuntimeOrigin(), pins = editorSessionPins.get(origin) ?? new Map<string, Set<symbol>>()
  editorSessionPins.set(origin, pins)
  const owners = pins.get(sessionId) ?? new Set<symbol>(), owner = Symbol('editor')
  owners.add(owner); pins.set(sessionId, owners); retainSessionChannels(sessionId)
  return () => {
    owners.delete(owner)
    if (!owners.size) pins.delete(sessionId)
    retainSessionChannels()
  }
}
/** Keep the view's session channel connected while it observes events. */
export function openPluginSessionChannel(origin: RuntimeOrigin, sessionId: string): () => void {
  if (origin !== currentRuntimeOrigin()) throw new Error('当前世界已切换')
  const release = pinSessionChannel(sessionId)
  void sessionChannels().ensure(sessionId).catch(() => {}) // Channel status and retry are managed by the pool.
  return release
}
export function forgetSessionChannel(sessionId: string): void { sessionPool?.forget(sessionId) }
export function subscribeSessionChannelStatus(listener: (status: SessionChannelStatus) => void): () => void {
  sessionStatusListeners.add(listener)
  for (const status of sessionPool?.snapshot() ?? []) listener(status)
  return () => { sessionStatusListeners.delete(listener) }
}
function closeAccountConnection() {
  connectionGeneration++
  sessionPool?.dispose()
  sessionPool = undefined
  client?.close()
  client = undefined
  connection = undefined
  connectedOrigin = undefined
  connectingOrigin = undefined
}
if (typeof window !== "undefined") {
  window.addEventListener("edenagent:account-changed", closeAccountConnection)
  window.addEventListener("edenagent:runtime-origin-changed", closeAccountConnection)
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === "agent.auth_token") closeAccountConnection()
  })
}
const reconnectInitialDelayMs = 500
const reconnectMaxDelayMs = 10_000

async function capabilityToken(origin: RuntimeOrigin = currentRuntimeOrigin()): Promise<string> {
  const configured = (
    origin === "local"
      ? env?.VITE_EDEN_AGENT_LOCAL_CAPABILITY_TOKEN
      : (env?.VITE_EDEN_AGENT_MON_CAPABILITY_TOKEN ?? env?.VITE_EDEN_AGENT_CAPABILITY_TOKEN)
  )?.trim()
  if (configured) {
    workspaceIds[origin] = env?.VITE_EDEN_AGENT_WORKSPACE_ID
    return configured
  }
  const desktop = await window.edenAgentDesktop?.getAgentCapability?.(origin)
  if (desktop?.token) {
    workspaceIds[origin] = desktop.workspaceId
    if (desktop.baseUrl) desktopBaseUrls[origin] = desktop.baseUrl
    return desktop.token
  }
  throw new Error("Eden Agent capability token is unavailable")
}

/** Non-secret namespace for local interface preferences. */
export async function getWorkspaceIdentity(origin: RuntimeOrigin): Promise<string> {
  await capabilityToken(origin)
  return workspaceIds[origin] ?? agentHttpBaseUrl(origin)
}

async function connectedClient(): Promise<EdenAgentRpcClient> {
  const requestedOrigin = getStoredRuntimeOrigin() ?? "mon"
  const revision = getRuntimeOriginRevision()
  if (client && (connectedOrigin !== requestedOrigin || connectedRevision !== revision)) {
    client.close()
    client = undefined
    connection = undefined
    connectedOrigin = undefined
  }
  if (connection && (connectingOrigin !== requestedOrigin || connectingRevision !== revision)) {
    connectionGeneration += 1
    connection = undefined
    connectingOrigin = undefined
  }
  if (client) return client
  if (connection) return connection
  const generation = ++connectionGeneration
  connectingOrigin = requestedOrigin
  connectingRevision = revision
  const pending = (async () => {
    const next = new EdenAgentRpcClient()
    let closeInfo: RpcCloseInfo | undefined
    next.onClose((info) => {
      closeInfo = info
      if (client !== next) return
      client = undefined
      connection = undefined
      connectedOrigin = undefined
      connectingOrigin = undefined
      for (const listener of statusListeners) listener(false, connectionCloseMessage(info))
    })
    try {
      const token = await capabilityToken(requestedOrigin)
      if (revision !== getRuntimeOriginRevision())
        throw new Error("World changed while resolving connection capability")
      const websocketUrl = `${agentHttpBaseUrl(requestedOrigin).replace(/^http/, "ws")}/rpc`
      const initialized = initializeResultSchema.parse(
        await next.connect(
          websocketUrl,
          token,
          "dev",
          requestedOrigin,
          requestedOrigin === "mon" ? (getStoredToken() ?? undefined) : undefined,
          { eventMode: "discovery", workspaceId: workspaceIds[requestedOrigin] },
        ),
      )
      if (initialized.runtimeOrigin !== requestedOrigin) {
        throw new Error(
          `Eden Agent runtime origin mismatch: requested ${requestedOrigin}, received ${initialized.runtimeOrigin}`,
        )
      }
      if (
        generation !== connectionGeneration ||
        revision !== getRuntimeOriginRevision() ||
        currentRuntimeOrigin() !== requestedOrigin
      ) {
        throw new Error("Eden Agent runtime changed while the connection was initializing")
      }
    } catch (error) {
      // Keep a server close during initialize; local cleanup must not replace its cause.
      const connectionError = closeInfo && closeInfo.reason !== "RPC connection initialization failed"
        ? new Error(connectionCloseMessage(closeInfo)) : error
      next.close()
      throw connectionError
    }
    const lastSequences = new Map<string, bigint>()
    next.on("session.discovered", raw => {
      if (client !== next || revision !== getRuntimeOriginRevision()) return
      const parsed = rpcNotifications["session.discovered"].safeParse(raw)
      if (!parsed.success) { next.close({ code: 1000, reason: "invalid session discovery" }); return }
      void sessionChannels().ensure(parsed.data.sessionId, parsed.data.afterSeq).catch(() => {})
    })
    next.on("session.event", (raw) => {
      if (client !== next || revision !== getRuntimeOriginRevision() || currentRuntimeOrigin() !== requestedOrigin)
        return
      const parsed = rpcNotifications["session.event"].safeParse(raw)
      if (!parsed.success) {
        next.close({ code: 1000, reason: "invalid session event" })
        return
      }
      const event = parsed.data
      const sequence = BigInt(event.seq)
      const previous = lastSequences.get(event.sessionId)
      if (previous !== undefined) {
        if (sequence <= previous) return
        if (sequence !== previous + 1n) {
          // Reconnect to refresh durable snapshots, including pending interactions.
          // Replaying historical notifications could repeat media side effects.
          next.close({ code: 1000, reason: "event sequence gap" })
          return
        }
      }
      lastSequences.set(event.sessionId, sequence)
      for (const listener of eventListeners) listener(event)
    })
    next.on("server.warning", (raw) => {
      if (client !== next || revision !== getRuntimeOriginRevision() || currentRuntimeOrigin() !== requestedOrigin)
        return
      const parsed = rpcNotifications["server.warning"].safeParse(raw)
      if (!parsed.success) next.close({ code: 1000, reason: "invalid server warning" })
      else if (parsed.data.code === "event_stream_lagged") next.close({ code: 1000, reason: "event stream lagged" })
    })
    client = next
    connectedOrigin = requestedOrigin
    connectedRevision = revision
    connectingOrigin = undefined
    for (const listener of statusListeners) listener(true)
    return next
  })().catch((error) => {
    if (generation === connectionGeneration) {
      connection = undefined
      connectingOrigin = undefined
      for (const listener of statusListeners) {
        listener(false, error instanceof Error ? error.message : String(error))
      }
    }
    throw error
  })
  connection = pending
  return connection
}

export async function rpcRequest<K extends keyof RpcMethodMap>(
  method: K,
  params: RpcMethodMap[K]["params"],
): Promise<RpcMethodMap[K]["result"]> {
  return rpcRequestForOrigin(currentRuntimeOrigin(), method, params)
}

export async function rpcRequestForOrigin<K extends keyof RpcMethodMap>(
  origin: RuntimeOrigin,
  method: K,
  params: RpcMethodMap[K]["params"],
  revision = getRuntimeOriginRevision(),
): Promise<RpcMethodMap[K]["result"]> {
  if (currentRuntimeOrigin() !== origin || getRuntimeOriginRevision() !== revision)
    throw new Error("当前世界已切换，请重新打开")
  const sessionId = !method.startsWith("agent.roles.import.") && params && typeof params === "object" && "sessionId" in params && typeof params.sessionId === "string"
    ? params.sessionId : undefined
  const pool = sessionId ? sessionChannels() : undefined
  const current = sessionId ? await pool!.ensure(sessionId) : await connectedClient()
  const ownsConnection = () => sessionId ? pool === sessionPool && pool!.owns(sessionId, current) : current === client && connectedOrigin === origin
  if (
    currentRuntimeOrigin() !== origin ||
    getRuntimeOriginRevision() !== revision ||
    !ownsConnection()
  )
    throw new Error("当前世界已切换，请重新打开")
  const result = await requestWithContract(current, method, params)
  if (currentRuntimeOrigin() !== origin || getRuntimeOriginRevision() !== revision || !ownsConnection())
    throw new Error("世界切换前的请求结果未确认，请刷新后核对，勿自动重试")
  if (method === "session.create" && result && typeof result === "object" && "id" in result && typeof result.id === "string")
    void sessionChannels().ensure(result.id, "0").catch(() => {}) // Creation succeeded; channel feedback owns reconnect, never retry creation implicitly.
  if (method === "session.read" && sessionId && result && typeof result === "object" && "executionStatus" in result)
    pool!.activity(sessionId, result.executionStatus !== "idle")
  return result
}

export async function rpcRequestWithTimeout<K extends keyof RpcMethodMap>(
  method: K,
  params: RpcMethodMap[K]["params"],
  timeoutMs: number,
): Promise<RpcMethodMap[K]["result"]> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      rpcRequest(method, params),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new Error(`请求 ${String(method)} 超时（${Math.ceil(timeoutMs / 1000)} 秒）`))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

export async function createRealtimeSttSocket(sessionId: string): Promise<WebSocket> {
  const origin = currentRuntimeOrigin()
  const revision = getRuntimeOriginRevision()
  const token = await capabilityToken(origin)
  if (currentRuntimeOrigin() !== origin || getRuntimeOriginRevision() !== revision)
    throw new Error("World changed while opening realtime speech")
  const url = new URL(`${agentHttpBaseUrl(origin).replace(/^http/, "ws")}/voice/stt/realtime`)
  url.searchParams.set("session_id", sessionId)
  const socket = new WebSocket(url, [
    EDEN_AGENT_WEBSOCKET_PROTOCOL,
    `${EDEN_AGENT_TOKEN_PROTOCOL_PREFIX}${token}`,
    ...(origin === "mon"
      ? [
          `eden-core.${btoa(getStoredToken() ?? "")
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replaceAll("=", "")}`,
        ]
      : []),
  ])
  const changed = () => {
    if (revision !== getRuntimeOriginRevision()) socket.close()
  }
  window.addEventListener("edenagent:account-changed", changed)
  window.addEventListener("storage", changed)
  socket.addEventListener("close", () => {
    window.removeEventListener("edenagent:account-changed", changed)
    window.removeEventListener("storage", changed)
  })
  return socket
}

export function resolveVoiceBlobUrl(blobId: string, scope: ObjectUrlScope): Promise<string> {
  return resolveRuntimeBlobUrl(blobId, currentRuntimeOrigin(), scope)
}

export function resolveRuntimeBlobUrl(blobId: string, origin: "mon" | "local", scope: ObjectUrlScope): Promise<string> {
  if (origin !== currentRuntimeOrigin()) return Promise.reject(new Error("Attachment belongs to another world"))
  const revision = getRuntimeOriginRevision()
  const cacheKey = `${origin}:${revision}:${blobId}`
  return scope.resolve(cacheKey, async (signal) => {
    if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision())
      throw new Error("Attachment belongs to another account or world")
    const token = await capabilityToken(origin)
    if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision())
      throw new Error("Account or world changed while loading attachment")
    const response = await fetch(`${agentHttpBaseUrl(origin)}/blobs/${encodeURIComponent(blobId)}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        ...(origin === "mon" ? { "x-eden-core-token": getStoredToken() ?? "" } : {}),
      },
      signal,
    })
    if (!response.ok) throw new Error(`Unable to read attachment: ${response.status}`)
    const blob = await response.blob()
    if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision())
      throw new Error("Account or world changed while loading attachment")
    return blob
  })
}

export async function subscribeRpcEvents(
  onEvent: (event: SessionEvent) => void,
  onStatus?: (connected: boolean, error?: string) => void,
): Promise<() => void> {
  let disposed = false
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectAttempt = 0
  let connecting = false
  let connected = false

  const clearReconnectTimer = () => {
    if (!reconnectTimer) return
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }

  const connect = () => {
    if (disposed || connecting || connected) return
    connecting = true
    void connectedClient()
      .then(() => {
        if (!disposed && !connected) statusListener(true)
      })
      .catch(() => {
        // connectedClient broadcasts the concrete failure through statusListeners.
      })
      .finally(() => {
        connecting = false
      })
  }

  const scheduleReconnect = () => {
    if (disposed || connected || reconnectTimer) return
    const delay = Math.min(reconnectInitialDelayMs * 2 ** reconnectAttempt, reconnectMaxDelayMs)
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      connect()
    }, delay)
  }

  const statusListener = (nextConnected: boolean, error?: string) => {
    if (disposed) return
    connected = nextConnected
    onStatus?.(nextConnected, error)
    if (nextConnected) {
      reconnectAttempt = 0
      clearReconnectTimer()
    } else {
      scheduleReconnect()
    }
  }

  eventListeners.add(onEvent)
  statusListeners.add(statusListener)
  connect()
  return () => {
    disposed = true
    clearReconnectTimer()
    eventListeners.delete(onEvent)
    statusListeners.delete(statusListener)
  }
}

export async function uploadAttachments(
  attachments: Array<PromptAttachment | string>,
  signal?: AbortSignal,
): Promise<AttachmentRef[]> {
  const origin = currentRuntimeOrigin()
  return uploadAttachmentBatch(attachments, origin, agentHttpBaseUrl(origin), () => capabilityToken(origin), signal)
}

export async function uploadRuntimeBlob(content: Blob, signal?: AbortSignal) {
  const origin = currentRuntimeOrigin()
  const revision = getRuntimeOriginRevision()
  const token = await capabilityToken(origin)
  if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision()) throw new Error("账号或世界已切换")
  const result = await uploadBlob(
    agentHttpBaseUrl(origin),
    token,
    content,
    signal,
    origin === "mon" ? (getStoredToken() ?? undefined) : undefined,
  )
  if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision()) throw new Error("账号或世界已切换")
  return result
}

type JsonObject = Record<string, unknown>

function apiParticipants(value: unknown): SessionParticipant[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((rawParticipant): SessionParticipant[] => {
    const participant = jsonObject(rawParticipant)
    if (!participant) return []
    const actorId = optionalID(participant.actorId)
    if (actorId === undefined) return []
    const profile = jsonObject(participant.profile)
    const character = jsonObject(profile?.character)
    return [
      {
        actorId,
        actorName: optionalString(participant.actorName) ?? "",
        characterID: optionalID(participant.characterId ?? participant.characterID ?? character?.id),
        characterName: optionalString(participant.characterName),
        signature: optionalString(participant.signature),
        avatarUrl: optionalString(participant.avatarUrl),
        standingImageUrl: optionalString(participant.standingImageUrl),
        ttsConfigID: participant.ttsConfigId == null ? undefined : Number(participant.ttsConfigId),
        sttConfigID:
          participant.sttConfigId == null ? optionalNumber(character?.stt_config_id) : Number(participant.sttConfigId),
        position: optionalNumber(participant.position) ?? 0,
      },
    ]
  })
}

export function apiSession(session: import("@eden/api").SessionSummary): ApiSession {
  const participants = apiParticipants(session.participants)
  return {
    id: session.id,
    title: session.title,
    archived: session.archived ?? false,
    pinned: session.pinned ?? false,
    pinUpdatedAt: session.pinUpdatedAt ?? 0,
    projectId: session.projectId,
    projectRevision: session.projectRevision,
    purpose: session.purpose,
    sourceChannel: session.sourceChannel,
    runtimeOrigin: session.runtimeOrigin,
    runtimeStatus: session.executionStatus,
    activeTurnID: session.activeTurnId,
    time: { created: Number(session.createdAt), updated: Number(session.updatedAt) },
    participants,
    participantActorIds: participants.map((participant) => participant.actorId),
    ...(session.contextTokens == null ? {} : { contextTokens: Number(session.contextTokens) }),
    ...(session.tokenBreakdown == null ? {} : { tokenBreakdown: apiTokenBreakdown(session.tokenBreakdown) }),
  }
}

function apiTokenBreakdown(value: unknown): import("../types").TokenBreakdown {
  const breakdown = jsonObject(value) ?? {}
  const number = (key: string) => {
    const item = breakdown[key]
    return typeof item === "bigint" ? Number(item) : optionalNumber(item)
  }
  return {
    character: number("character"),
    skills: number("skills"),
    system: number("system"),
    tools: number("tools"),
    history: number("history"),
    cacheRead: number("cacheRead"),
    cacheMiss: number("cacheMiss"),
    cacheHitRate: number("cacheHitRate"),
    providerInput: breakdown.providerInput == null ? undefined : number("providerInput"),
    providerOutput: breakdown.providerOutput == null ? undefined : number("providerOutput"),
    providerAdjustment: number("providerAdjustment"),
    contextMeasurement: breakdown.contextMeasurement === "provider" ? "provider" : "estimated",
    promptCacheFingerprint: optionalString(breakdown.promptCacheFingerprint),
    promptCacheEpoch: number("promptCacheEpoch"),
    promptCacheInvalidationReason: optionalString(breakdown.promptCacheInvalidationReason),
    tokenizer: optionalString(breakdown.tokenizer),
    tokenizerModel: optionalString(breakdown.tokenizerModel),
  }
}

function jsonObject(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : undefined
}

function sessionEventMessage(event: SessionEvent): JsonObject | undefined {
  return jsonObject(jsonObject(event.payload)?.message)
}

export function sessionEventMessageRole(event: SessionEvent): string | undefined {
  return optionalString(sessionEventMessage(event)?.role)
}

export function sessionEventMessageID(event: SessionEvent): string {
  const payload = jsonObject(event.payload)
  return optionalString(payload?.messageId) ?? optionalString(payload?.messageID) ?? event.id
}

export function sessionEventToolResultCallID(event: SessionEvent): string | undefined {
  const message = sessionEventMessage(event)
  return message?.role === "toolResult" ? optionalString(message.toolCallId) : undefined
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function optionalTimestamp(value: unknown): number | undefined {
  if (typeof value === "bigint") return Number(value)
  return optionalNumber(value)
}

function optionalID(value: unknown): string | number | undefined {
  return typeof value === "string" || typeof value === "number" ? value : undefined
}

function apiSpeaker(value: unknown): (SessionParticipant & { turnIndex?: number; beatIndex?: number }) | undefined {
  const speaker = jsonObject(value)
  const actorId = optionalID(speaker?.actorId)
  if (!speaker || actorId === undefined) return undefined
  const characterID = optionalID(speaker.characterID)
  const ttsConfigID = optionalNumber(speaker.ttsConfigID)
  return {
    actorId,
    actorName: optionalString(speaker.actorName) ?? "",
    ...(characterID === undefined ? {} : { characterID }),
    ...(optionalString(speaker.characterName) ? { characterName: optionalString(speaker.characterName) } : {}),
    ...(optionalString(speaker.signature) ? { signature: optionalString(speaker.signature) } : {}),
    ...(optionalString(speaker.avatarUrl) ? { avatarUrl: optionalString(speaker.avatarUrl) } : {}),
    ...(optionalString(speaker.standingImageUrl) ? { standingImageUrl: optionalString(speaker.standingImageUrl) } : {}),
    ...(ttsConfigID === undefined ? {} : { ttsConfigID }),
    ...(optionalNumber(speaker.position) === undefined ? {} : { position: optionalNumber(speaker.position) }),
    ...(optionalNumber(speaker.turnIndex) === undefined ? {} : { turnIndex: optionalNumber(speaker.turnIndex) }),
    ...(optionalNumber(speaker.beatIndex) === undefined ? {} : { beatIndex: optionalNumber(speaker.beatIndex) }),
  }
}

function apiDirectorScene(value: unknown): CompanionDirectorScene | undefined {
  const scene = jsonObject(value)
  if (!scene) return undefined
  return {
    domain: optionalString(scene.domain) ?? "",
    interactionType: optionalString(scene.interactionType) ?? "",
    confidence: optionalNumber(scene.confidence) ?? 0,
    summary: optionalString(scene.summary) ?? "",
  }
}

function apiDirectorExecution(value: unknown): CompanionDirectorExecution | undefined {
  const execution = jsonObject(value)
  if (!execution) return undefined
  const leadActorId = optionalID(execution.leadActorId)
  const toolOwnerActorId = optionalID(execution.toolOwnerActorId)
  return {
    mode: optionalString(execution.mode) ?? "",
    ...(leadActorId === undefined ? {} : { leadActorId }),
    ...(toolOwnerActorId === undefined ? {} : { toolOwnerActorId }),
    observationStrategy: optionalString(execution.observationStrategy) ?? "",
  }
}

type ApiOrchestration = NonNullable<Extract<ApiMessageInfo, { role: "assistant" }>["orchestration"]>

function apiOrchestration(value: unknown): ApiOrchestration | undefined {
  const orchestration = jsonObject(value)
  if (!orchestration) return undefined
  const scene = apiDirectorScene(orchestration.scene)
  const execution = apiDirectorExecution(orchestration.execution)
  const replyToBeat = orchestration.replyToBeat === null ? null : optionalNumber(orchestration.replyToBeat)
  return {
    ...(optionalString(orchestration.planID) ? { planID: optionalString(orchestration.planID) } : {}),
    ...(optionalString(orchestration.directorSource)
      ? { directorSource: optionalString(orchestration.directorSource) }
      : {}),
    ...(orchestration.directorDiagnostic === null
      ? { directorDiagnostic: null }
      : optionalString(orchestration.directorDiagnostic)
        ? { directorDiagnostic: optionalString(orchestration.directorDiagnostic) }
        : {}),
    ...(scene ? { scene } : {}),
    ...(execution ? { execution } : {}),
    ...(optionalNumber(orchestration.beatIndex) === undefined
      ? {}
      : { beatIndex: optionalNumber(orchestration.beatIndex) }),
    ...(optionalString(orchestration.speechAct) ? { speechAct: optionalString(orchestration.speechAct) } : {}),
    ...(optionalString(orchestration.addressTo) ? { addressTo: optionalString(orchestration.addressTo) } : {}),
    ...(replyToBeat === undefined ? {} : { replyToBeat }),
    ...(optionalString(orchestration.intent) ? { intent: optionalString(orchestration.intent) } : {}),
  }
}

function subagentStatus(value: unknown): SubagentStatus | undefined {
  switch (value) {
    case "queued":
    case "running":
    case "completed":
    case "failed":
    case "interrupted":
      return value
    default:
      return undefined
  }
}

function apiSubagentResult(value: unknown): SubagentResult | null {
  if (value === null || value === undefined) return null
  const result = jsonObject(value)
  if (!result || typeof result.content !== "string") return null
  const artifacts = Array.isArray(result.artifacts)
    ? result.artifacts.flatMap((item) => {
        const record = jsonObject(item)
        return record ? [record] : []
      })
    : []
  const tests = Array.isArray(result.tests)
    ? result.tests.flatMap((item) => {
        const record = jsonObject(item)
        return record ? [record] : []
      })
    : []
  const changedFiles = Array.isArray(result.changedFiles)
    ? result.changedFiles.filter((item): item is string => typeof item === "string")
    : []
  const details = jsonObject(result.details)
  return {
    content: result.content,
    ...(optionalString(result.summary) ? { summary: optionalString(result.summary) } : {}),
    ...(artifacts.length > 0 ? { artifacts } : {}),
    ...(changedFiles.length > 0 ? { changedFiles } : {}),
    ...(tests.length > 0 ? { tests } : {}),
    ...(details ? { details } : {}),
  }
}

export function mapAgentThreadForView(value: unknown): SubagentThread | undefined {
  const agent = jsonObject(value)
  const id = optionalString(agent?.id)
  const rootSessionID = optionalString(agent?.sessionId)
  const agentPath = optionalString(agent?.agentPath)
  const taskName = optionalString(agent?.taskName)
  const role = optionalString(agent?.role)
  const status = subagentStatus(agent?.status)
  const createdAt = optionalTimestamp(agent?.createdAt)
  const updatedAt = optionalTimestamp(agent?.updatedAt)
  if (
    !agent ||
    !id ||
    !rootSessionID ||
    !agentPath ||
    !taskName ||
    !role ||
    !status ||
    createdAt === undefined ||
    updatedAt === undefined
  ) {
    return undefined
  }
  const config = jsonObject(agent.config)
  const policy = jsonObject(config?.policy)
  const model = jsonObject(config?.model)
  const provider = optionalString(model?.provider)
  const modelID = optionalString(model?.model)
  const coordinationBatchID = optionalString(agent.coordinationBatchId)
  const sandboxMode = optionalString(policy?.sandboxMode)
  const metadata: Record<string, unknown> = {
    ...(coordinationBatchID ? { coordinationBatchID } : {}),
    ...(sandboxMode ? { sandboxMode } : {}),
    ...(provider || modelID ? { model: [provider, modelID].filter(Boolean).join("/") } : {}),
  }
  return {
    id,
    rootSessionID,
    parentID: optionalString(agent.parentId) ?? null,
    agentPath,
    taskName,
    role,
    status,
    depth: agentPath.split("/").filter(Boolean).length - 1,
    createdAt,
    updatedAt,
    startedAt: optionalTimestamp(agent.startedAt) ?? null,
    completedAt: optionalTimestamp(agent.completedAt) ?? null,
    error: optionalString(agent.error) ?? null,
    result: apiSubagentResult(agent.result),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
  }
}

function messageParts(sessionID: string, messageID: string, message: JsonObject, completedAt?: number): ApiPart[] {
  const rawContent = message.content
  const blocks =
    typeof rawContent === "string"
      ? [{ type: "text", text: rawContent }]
      : Array.isArray(rawContent)
        ? rawContent.flatMap((block) => {
            const object = jsonObject(block)
            return object ? [object] : []
          })
        : []
  return blocks.flatMap((block, index): ApiPart[] => {
    const id = `${messageID}-part-${index}`
    if (block.type === "text") {
      return [
        {
          id,
          messageID,
          sessionID,
          type: "text",
          text: String(block.text ?? ""),
          ...(completedAt === undefined ? {} : { time: { end: completedAt } }),
        },
      ]
    }
    if (block.type === "thinking") {
      return [
        {
          id,
          messageID,
          sessionID,
          type: "reasoning",
          text: String(block.thinking ?? ""),
          source: "model",
          ...(completedAt === undefined ? {} : { time: { end: completedAt } }),
        },
      ]
    }
    if (block.type === "image") {
      return [
        {
          id,
          messageID,
          sessionID,
          type: "file",
          mime: String(block.mimeType ?? "image/png"),
          url: `data:${String(block.mimeType ?? "image/png")};base64,${String(block.data ?? "")}`,
        },
      ]
    }
    if (block.type === "attachment" && typeof block.blobId === "string" && typeof block.mime === "string") {
      return [
        {
          id,
          messageID,
          sessionID,
          type: "file",
          mime: block.mime,
          url: blobReference(currentRuntimeOrigin(), block.blobId),
          ...(typeof block.filename === "string" ? { filename: block.filename } : {}),
        },
      ]
    }
    if (block.type === "sticker") {
      const stickerID = Number(block.stickerID ?? block.stickerId)
      const characterID = Number(block.characterID ?? block.characterId)
      const name = optionalString(block.name)
      const url = optionalString(block.url)
      if (!Number.isFinite(stickerID) || !Number.isFinite(characterID) || !name || !url) return []
      return [
        {
          id,
          messageID,
          sessionID,
          type: "sticker",
          stickerID,
          characterID,
          name,
          url,
          ...(optionalString(block.mime) ? { mime: optionalString(block.mime) } : {}),
          ...(optionalString(block.alt) ? { alt: optionalString(block.alt) } : {}),
        },
      ]
    }
    if (block.type === "toolCall") {
      return [
        {
          id: String(block.id ?? id),
          messageID,
          sessionID,
          type: "tool",
          tool: String(block.name ?? "tool"),
          state: { status: "running", input: block.arguments ?? {} },
        },
      ]
    }
    return []
  })
}

function toolResultOutput(message: JsonObject): string {
  const blocks = Array.isArray(message.content) ? message.content : []
  return blocks
    .flatMap((block) => {
      const value = jsonObject(block)
      return value?.type === "text" && typeof value.text === "string" ? [value.text] : []
    })
    .join("\n")
}

function toolResultPart(event: SessionEvent, messageID: string): ApiToolPart | undefined {
  if (event.eventType !== "agent.message_end") return undefined
  const message = sessionEventMessage(event)
  const toolCallID = sessionEventToolResultCallID(event)
  if (!message || !toolCallID) return undefined

  const tool = optionalString(message.toolName) ?? "tool"
  const output = toolResultOutput(message)
  const details = message.details
  const error = jsonObject(message.error)
  const errorCode = optionalString(error?.code)
  const errorMessage = optionalString(error?.message) ?? (output || "Tool execution failed")
  const retryable = typeof error?.retryable === "boolean" ? error.retryable : undefined
  const end = Number(message.timestamp ?? event.createdAt)
  const isError = message.isError === true || message.success === false
  const state: ApiToolState = isError
    ? {
        status: errorCode === "aborted" ? "aborted" : "error",
        error: errorMessage,
        ...(errorCode ? { errorCode } : {}),
        ...(retryable === undefined ? {} : { retryable }),
        ...(details === undefined ? {} : { details }),
        time: { end },
      }
    : {
        status: "completed",
        output,
        ...(details === undefined ? {} : { details }),
        time: { end },
      }
  return { id: toolCallID, messageID, sessionID: event.sessionId, type: "tool", tool, state }
}

export function apiMessage(event: SessionEvent, messageID = sessionEventMessageID(event)): ApiMessage | undefined {
  const compacted = stickerMessage(event) ?? compactionMessage(event) ?? compactionCommandMessage(event)
  if (compacted) return compacted
  const payload = event.payload as JsonObject
  const message = payload.message as JsonObject | undefined
  if (message?.display === false || message?.internalHandoff === true) return undefined
  const role = message?.role
  if (role !== "user" && role !== "assistant") return undefined
  const created = Number(message.timestamp ?? event.createdAt)
  const turnID = event.turnId == null ? undefined : String(event.turnId)
  const speaker = apiSpeaker(message.speaker)
  const orchestration = apiOrchestration(message.orchestration)
  const info: ApiMessageInfo =
    role === "user"
      ? { id: messageID, role, ...(turnID ? { turnID } : {}), time: { created } }
      : {
          id: messageID,
          role,
          ...(turnID ? { turnID } : {}),
          turnTiming: readTurnTiming(payload.turnTiming),
          modelID: optionalString(message.model) ?? "",
          providerID: optionalString(message.provider) ?? "",
          ...(speaker ? { speaker } : {}),
          ...(orchestration ? { orchestration } : {}),
          time: { created, completed: event.eventType.endsWith("message_end") ? Number(event.createdAt) : undefined },
          ...(message.errorMessage ? { error: { message: modelFailureMessage(String(message.errorMessage)) } } : {}),
        }
  return {
    info,
    parts: messageParts(
      event.sessionId,
      messageID,
      message,
      event.eventType === "agent.message_end" ? Number(event.createdAt) : undefined,
    ),
  }
}

export function mapMemoForView(memo: MemoInfo): JsonObject {
  const iso = (value: number | null | undefined) => (value == null ? null : new Date(Number(value)).toISOString())
  return {
    delivery: memo.delivery ?? { channel: 'auto' },
    id: Number(memo.id),
    user: 0,
    title: memo.title,
    content: memo.content,
    kind: memo.kind,
    status: memo.status,
    priority: memo.priority,
    remind_at: iso(memo.remindAt),
    due_at: iso(memo.dueAt),
    repeat_rule: memo.repeatRule,
    source: memo.source,
    related_session_id: memo.relatedSessionId,
    related_message_id: "",
    semantic_task_id: "",
    last_triggered_at: iso(memo.lastTriggeredAt),
    snoozed_until: iso(memo.snoozedUntil),
    trigger_at: iso(memo.snoozedUntil ?? memo.remindAt ?? memo.dueAt),
    completed_at: iso(memo.completedAt),
    metadata: memo.metadata,
    created_at: iso(memo.createdAt),
    updated_at: iso(memo.updatedAt),
  }
}

export function projectSessionEvent(event: SessionEvent, messageID?: string): JsonObject[] {
  const sessionID = event.sessionId
  if (event.eventType === "agent.message_start" && sessionEventMessageID(event).startsWith("signal:")) return []
  const completedTool = messageID ? toolResultPart(event, messageID) : undefined
  if (completedTool) {
    return [{ type: "message.part.updated", properties: { sessionID, part: completedTool } }]
  }
  if (sessionEventMessageRole(event) === "toolResult") return []
  if (
    event.eventType === "workspace.changed" ||
    event.eventType === "workspace.switch_failed" ||
    event.eventType === "tools.changed"
  ) {
    return [{ type: event.eventType, properties: { ...(event.payload as JsonObject), sessionID } }]
  }
  if (event.eventType === "character.action.changed") {
    const value = event.payload as JsonObject
    return [
      {
        type: "character.action.changed",
        properties: {
          sessionID,
          characterID: value.characterID ?? value.characterId ?? null,
          characterName: value.characterName,
          action: value.action,
          group: value.group ?? null,
          groupItem: value.groupItem ?? null,
          imageUrl: value.imageUrl,
          reason: value.reason,
          source: value.source,
          motion: value.motion,
          effect: value.effect,
          intensity: value.intensity,
          effectAnchor: value.effectAnchor,
          performanceID: value.performanceID,
          time: value.time ?? Number(event.createdAt),
        },
      },
    ]
  }
  if (event.eventType === "character.sticker.sent") {
    const sticker = stickerMessage(event)
    return sticker ? [{ type: "message.updated", properties: { sessionID, info: sticker.info } },
      ...sticker.parts.map(part => ({ type: "message.part.updated", properties: { sessionID, part } }))] : []
  }
  if (event.eventType === "session.deleted") {
    return [{ type: "session.deleted", properties: { sessionID } }]
  }
  if (event.eventType === "message.deleted") {
    const id = optionalString(jsonObject(event.payload)?.messageId)
    return id ? [{ type: "message.removed", properties: { sessionID, messageID: id, deleted: true } }] : []
  }
  if (event.eventType === "session.title_updated") {
    const value = event.payload as JsonObject
    return [
      {
        type: "session.title_updated",
        properties: {
          sessionID,
          title: String(value.title ?? "新会话"),
          titleSource: String(value.titleSource ?? "generated"),
          updatedAt: Number(event.createdAt),
        },
      },
    ]
  }
  if (event.eventType === "session.archive_updated") {
    const value = jsonObject(event.payload)
    return typeof value?.archived === "boolean" ? [{ type: "session.archive_updated",
      properties: { sessionID, archived: value.archived, updatedAt: Number(event.createdAt) } }] : []
  }
  if (event.eventType === "session.pin_updated") {
    const value = jsonObject(event.payload)
    return typeof value?.pinned === "boolean" && typeof value.pinUpdatedAt === "number"
      ? [{ type: "session.pin_updated", properties: { sessionID, pinned: value.pinned, pinUpdatedAt: value.pinUpdatedAt } }] : []
  }
  if (event.eventType === "model.response") {
    const usage = modelContextUsage(event.payload)
    return usage
      ? [{ type: "session.context_usage", properties: { sessionID, ...usage, updatedAt: Number(event.createdAt) } }]
      : []
  }
  if (event.eventType === "context.usage_updated") {
    const value = event.payload as JsonObject
    const contextTokens = Number(value.contextTokens ?? 0)
    return [
      {
        type: "session.context_usage",
        properties: {
          sessionID,
          contextTokens: Number.isFinite(contextTokens) ? Math.max(0, contextTokens) : 0,
          tokenBreakdown: apiTokenBreakdown(value.tokenBreakdown),
          phase: value.phase,
          updatedAt: value.updatedAt ?? Number(event.createdAt),
        },
      },
    ]
  }
  if (event.eventType === "session.participants_updated" || event.eventType === "session.metadata.updated") {
    const value = event.payload as JsonObject
    return [
      {
        type: "session.participants_updated",
        properties: {
          sessionID,
          participants: apiParticipants(value.participants),
          updatedAt: Number(event.createdAt),
        },
      },
    ]
  }
  if (
    event.eventType === "session.assistant_handoff.requested" ||
    event.eventType === "session.assistant_handoff.completed" ||
    event.eventType === "session.assistant_handoff.failed"
  ) {
    const value = event.payload as JsonObject
    const status = event.eventType.endsWith(".requested")
      ? "scheduled"
      : event.eventType.endsWith(".completed")
        ? "completed"
        : "failed"
    const participant = apiParticipants([value.participant])[0]
    const handoff = {
      type: "session.assistant_handoff",
      properties: {
        sessionID,
        status,
        jobID: optionalString(value.jobId ?? value.jobID),
        actorId: optionalID(value.actorId),
        participant,
        error: optionalString(value.error),
        updatedAt: Number(event.createdAt),
      },
    }
    if (status !== "failed") return [handoff]
    return [
      handoff,
      {
        type: "session.error",
        properties: {
          sessionID,
          error: { message: optionalString(value.error) ?? "角色切换失败" },
        },
      },
    ]
  }
  if (event.eventType === "turn.started") {
    return [
      ...(event.turnId ? [{ type: "session.turn_timing", properties: { sessionID, turnID: String(event.turnId),
        timing: { startedAt: Number(event.createdAt) } } }] : []),
      { type: "session.status", properties: { sessionID, status: { type: "busy" } } },
    ]
  }
  if (event.eventType === "input.signal.interrupted" || event.eventType === "input.signal.rejected") {
    const inputID = optionalString(jsonObject(event.payload)?.inputId)
    return inputID ? [{ type: "message.steer_failed", properties: { sessionID, messageID: `signal:${inputID}` } }] : []
  }
  if (event.eventType === "turn.completed" || event.eventType === "input.completed") {
    return [
      ...(event.eventType === "turn.completed" && event.turnId ? [{ type: "session.turn_timing",
        properties: { sessionID, turnID: String(event.turnId), timing: {
          ...readTurnTiming((event.payload as JsonObject).turnTiming), completedAt: Number(event.createdAt),
        } } }] : []),
      { type: "session.status", properties: { sessionID, status: { type: "idle" } } },
    ]
  }
  if (
    event.eventType === "companion.director.started" ||
    event.eventType === "companion.plan" ||
    event.eventType === "companion.speaker.started" ||
    event.eventType === "companion.speaker.finished" ||
    event.eventType === "companion.director.completed" ||
    event.eventType === "companion.director.failed"
  ) {
    return [{ type: event.eventType, properties: event.payload as JsonObject }]
  }
  if (event.eventType === "turn.failed" || event.eventType === "input.interrupted") {
    return [
      {
        type: "session.error",
        properties: {
          sessionID,
          ...(event.turnId ? { turnID: String(event.turnId) } : {}),
          error: { message: modelFailureMessage(String((event.payload as JsonObject).reason ?? "Turn failed")) },
        },
      },
      { type: "session.status", properties: { sessionID, status: { type: "idle" } } },
    ]
  }
  if (event.eventType === "agent.stream_reset") {
    return [
      {
        type: "message.stream_reset",
        properties: {
          sessionID,
          messageID: messageID ?? event.id,
          reason: String((event.payload as JsonObject).reason ?? "Model stream restarted"),
        },
      },
    ]
  }
  if (
    event.eventType.startsWith("agent.message_") ||
    event.eventType === "agent.session_compact" ||
    event.eventType === "agent.compaction_progress" ||
    event.eventType === "agent.auto_compaction_failed" ||
    event.eventType === "input.queued"
  ) {
    const message = apiMessage(event, messageID)
    if (!message) return []
    return [
      { type: "message.updated", properties: { sessionID, info: message.info } },
      ...message.parts.map((part) => ({ type: "message.part.updated", properties: { sessionID, part } })),
    ]
  }
  if (event.eventType === "permission.requested") {
    const value = event.payload as JsonObject
    return [
      {
        type: "permission.asked",
        properties: {
          id: value.id,
          sessionID,
          permission: value.capability,
          patterns: [String(value.resource ?? "")],
          metadata: value.request ?? {},
          always: [String(value.resource ?? "")],
        },
      },
    ]
  }
  if (event.eventType === "permission.resolved") {
    return [
      {
        type: "permission.replied",
        properties: {
          sessionID,
          requestID: (event.payload as JsonObject).requestId,
          reply: "once",
        },
      },
    ]
  }
  if (event.eventType === "question.requested") {
    const value = event.payload as JsonObject
    return [
      {
        type: "question.asked",
        properties: {
          id: value.id,
          sessionID,
          ...(typeof value.turnId === 'string' ? { turnID: value.turnId } : {}),
          ...(typeof value.toolCallId === 'string' ? { toolCallID: value.toolCallId } : {}),
          questions: value.questions,
        },
      },
    ]
  }
  if (event.eventType === "question.resolved") {
    const value = event.payload as JsonObject
    return [
      {
        type: "question.replied",
        properties: {
          sessionID,
          requestID: value.requestId,
          answers: value.answers,
        },
      },
    ]
  }
  if (event.eventType === "media.requested") {
    const value = event.payload as JsonObject
    const request = (value.request ?? {}) as JsonObject
    return [
      {
        type: value.kind === "camera" ? "camera_capture.requested" : "screen_capture.requested",
        properties: { id: value.id, sessionID, ...request },
      },
    ]
  }
  if (event.eventType === "media.resolved") {
    const value = event.payload as JsonObject
    return [
      {
        type: value.kind === "camera" ? "camera_capture.replied" : "screen_capture.replied",
        properties: { requestID: value.id, sessionID, result: value.result, error: value.error },
      },
    ]
  }
  if (event.eventType.startsWith("subagent.") && !event.eventType.startsWith("subagent.agent_")) {
    const agent = mapAgentThreadForView(jsonObject(event.payload)?.agent)
    if (!agent) return []
    return [
      {
        type: event.eventType,
        properties: {
          sessionID,
          agent,
        },
      },
    ]
  }
  return []
}

function modelFailureMessage(message: string): string {
  if (/^terminated$/i.test(message.trim())) return "模型连接意外中断，请重试。"
  if (/stream ended|ended without/i.test(message)) return "模型响应流提前结束，请重试。"
  if (/fetch failed|ECONNRESET|socket hang up|connection (?:was )?(?:closed|lost)/i.test(message))
    return "模型网络连接失败，请重试。"
  return message
}
import { requestWithContract, type RpcMethodMap } from "./rpc-contracts"

/** Send cancellation on the same connection as synthesis, even during a world switch. */
export async function requestSpeechSynthesis(
  params: RpcMethodMap["voice.tts.synthesize"]["params"],
  signal?: AbortSignal,
) {
  const origin = currentRuntimeOrigin(),
    revision = getRuntimeOriginRevision()
  signal?.throwIfAborted()
  const connection = await sessionChannels().ensure(params.sessionId)
  signal?.throwIfAborted()
  if (origin !== currentRuntimeOrigin() || revision !== getRuntimeOriginRevision()) throw new Error("当前世界已切换")
  return cancellableSpeechRequest(
    (requestId) => requestWithContract(connection, "voice.tts.synthesize", { ...params, requestId }),
    (requestId) => requestWithContract(connection, "voice.tts.cancel", { sessionId: params.sessionId, requestId }),
    signal,
  )
}
