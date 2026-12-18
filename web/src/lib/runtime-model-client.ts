import { getStoredToken, resolveCoreBaseUrl } from './auth'
import { getRuntimeOriginRevision, getStoredRuntimeOrigin, type RuntimeOrigin } from './runtime-origin'
import { rpcRequestForOrigin } from './rpc-transport'
import { mapBoundRuntimeModels, mapLocalRuntimeModel, mapRuntimeModelCatalog, type ModelSelectionTarget, type RuntimeModelConfig } from './runtime-models'

function assertOrigin(origin: RuntimeOrigin) {
  if ((getStoredRuntimeOrigin() ?? 'mon') !== origin) throw new Error('World changed while loading model configuration')
}

async function coreConnection(origin: RuntimeOrigin) {
  assertOrigin(origin)
  const revision = getRuntimeOriginRevision()
  const coreToken = getStoredToken()
  if (!coreToken) throw new Error('not_authenticated: Core token missing')
  const coreBaseUrl = await resolveCoreBaseUrl()
  assertOrigin(origin)
  if (getStoredToken() !== coreToken || revision !== getRuntimeOriginRevision()) throw new Error('Core account changed; reload model configuration')
  return { coreToken, coreBaseUrl }
}

async function readConfig(sessionId: string | undefined, origin: RuntimeOrigin, method: 'model.catalog' | 'model.options') {
  assertOrigin(origin)
  const revision = getRuntimeOriginRevision()
  if (origin === 'local') return mapLocalRuntimeModel(await rpcRequestForOrigin(origin, 'model.read', sessionId ? { sessionId } : {}))
  const connection = await coreConnection(origin)
  const assertCurrent = () => {
    assertOrigin(origin)
    if (getStoredToken() !== connection.coreToken || revision !== getRuntimeOriginRevision()) throw new Error('Core account changed while loading model configuration')
  }
  let result
  try {
    result = await rpcRequestForOrigin(origin, method, { ...connection, ...(sessionId ? { sessionId } : {}) })
  } catch (error) {
    if (!sessionId || !(error instanceof Error) || !error.message.includes('Wait for the session to become idle before configuration')) throw error
    assertCurrent()
    const bound = await rpcRequestForOrigin(origin, 'model.read', { sessionId })
    assertCurrent()
    return mapBoundRuntimeModels(bound)
  }
  assertCurrent()
  return mapRuntimeModelCatalog(result)
}

const menuLifetime = 15_000
type MenuEntry = { request: Promise<RuntimeModelConfig>; expires: number }
let menuScope: { revision: number; token: string | null; entries: Map<string, MenuEntry> } | undefined
const listeners = new Set<(sessionId: string | undefined, config: RuntimeModelConfig) => void>()

export function subscribeModelBindings(listener: (sessionId: string | undefined, config: RuntimeModelConfig) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

if (typeof window !== 'undefined') {
  const reset = () => { menuScope = undefined }
  window.addEventListener('edenagent:account-changed', reset)
  window.addEventListener('edenagent:runtime-origin-changed', reset)
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === 'agent.auth_token' || event.key === 'agent.runtime_origin') reset()
  })
}

function menuEntries() {
  const revision = getRuntimeOriginRevision(), token = getStoredToken()
  if (!menuScope || menuScope.revision !== revision || menuScope.token !== token)
    menuScope = { revision, token, entries: new Map() }
  return menuScope.entries
}

function remember(sessionId: string | undefined, request: Promise<RuntimeModelConfig>, binding = false) {
  const entries = menuEntries(), key = sessionId ?? ''
  const entry = { request, expires: Infinity }
  entries.delete(key)
  entries.set(key, entry)
  if (entries.size > 12) entries.delete(entries.keys().next().value!)
  void request.then(config => {
    if (entries.get(key) !== entry || menuScope?.entries !== entries) return
    if (config.readOnly) entries.delete(key)
    else entry.expires = Date.now() + menuLifetime
    if (binding) for (const listener of listeners) listener(sessionId, config)
  }, () => { if (entries.get(key) === entry) entries.delete(key) })
  return request
}

// Session creation, participant changes and reconnects always verify and bind through the host.
// Their results may satisfy a menu read, but a menu read can never satisfy a binding.
export function getRuntimeModelConfig(sessionId?: string, origin: RuntimeOrigin = getStoredRuntimeOrigin() ?? 'mon') {
  const request = readConfig(sessionId, origin, 'model.catalog')
  return origin === 'mon' ? remember(sessionId, request, true) : request
}

export function getModelMenuConfig(sessionId?: string): Promise<RuntimeModelConfig> {
  const origin = getStoredRuntimeOrigin() ?? 'mon'
  if (origin === 'local') return readConfig(sessionId, origin, 'model.options')
  const existing = menuEntries().get(sessionId ?? '')
  if (existing && existing.expires > Date.now()) return existing.request
  return remember(sessionId, readConfig(sessionId, origin, 'model.options'))
}

export async function updateRuntimeModel(aiEntityId: number | string, sessionId?: string, target?: ModelSelectionTarget): Promise<RuntimeModelConfig> {
  const origin = getStoredRuntimeOrigin() ?? 'mon'
  if (origin === 'local') {
    const config = await getRuntimeModelConfig(sessionId, origin)
    if (String(config.current?.aiEntityId) !== String(aiEntityId)) throw new Error('本地模式不通过 Core 模型目录切换模型，请修改本地宿主模型配置。')
    return config
  }
  const revision = getRuntimeOriginRevision()
  const connection = await coreConnection(origin)
  // Character and default preferences can be shared by multiple sessions.
  const entries = menuEntries()
  entries.clear()
  const request = rpcRequestForOrigin(origin, 'model.select', { ...connection, aiEntityId,
    ...(sessionId ? { sessionId } : {}), ...(target ? { target } : {}) })
    .then(result => {
      assertOrigin(origin)
      if (getStoredToken() !== connection.coreToken || revision !== getRuntimeOriginRevision()) throw new Error('Core account changed; the model selection may have completed for the previous account. Reload before making another selection.')
      return mapRuntimeModelCatalog(result)
    }).finally(() => {
      for (const key of entries.keys()) if (key !== (sessionId ?? '')) entries.delete(key)
    })
  return remember(sessionId, request, true)
}
