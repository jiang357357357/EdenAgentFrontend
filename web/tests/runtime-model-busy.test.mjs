import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../src/lib/runtime-model-client.ts', import.meta.url))
const fixture = { origin: 'mon', token: 'fixture-account', calls: [], request: null }
globalThis.edenModelReadFixture = fixture
const { outputFiles } = await build({
  entryPoints: [source], bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'model-read-fixture', setup(builder) {
    builder.onResolve({ filter: /^\.\/(auth|runtime-origin|rpc-transport)$/ }, args => args.importer === source ? { path: args.path, namespace: 'fixture' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === './auth'
      ? "export const getStoredToken=()=>globalThis.edenModelReadFixture.token;export const resolveCoreBaseUrl=async()=> 'http://fixture.local';"
      : args.path === './runtime-origin' ? "export const getStoredRuntimeOrigin=()=>globalThis.edenModelReadFixture.origin; export const getRuntimeOriginRevision=()=>globalThis.edenModelReadFixture.revision;"
      : "export const rpcRequestForOrigin=async(origin,method,params)=>{const f=globalThis.edenModelReadFixture;f.calls.push({origin,method,params});return f.request(method,params)};", loader: 'js' }))
  } }],
})
const { getRuntimeModelConfig, getModelMenuConfig, updateRuntimeModel, subscribeModelBindings } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)
const busy = () => new Error('Wait for the session to become idle before configuration')
const bound = { id: 'deepseek-chat', provider: 'deepseek', label: 'DeepSeek 测试', aiEntityId: 42, source: 'core', available: true, contextWindow: 128000 }
beforeEach(() => { fixture.revision = (fixture.revision ?? 0) + 1; fixture.origin = 'mon'; fixture.token = 'fixture-account'; fixture.calls = []; fixture.request = null })

test('busy sessions display the server-bound model through its read-only endpoint', async () => {
  fixture.request = async method => { if (method === 'model.catalog') throw busy(); assert.equal(method, 'model.read'); return bound }
  const config = await getRuntimeModelConfig('session')
  assert.equal(config.current.label, 'DeepSeek 测试')
  assert.equal(config.current.modelID, 'deepseek-chat')
  assert.equal(config.current.contextWindow, 128000)
  assert.equal(config.readOnly, true)
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.catalog', 'model.read'])
  assert.deepEqual(fixture.calls[1].params, { sessionId: 'session' })
})

test('authentication, ownership and other failures are not replaced by a model fallback', async () => {
  for (const message of ['Unauthorized', 'Session is not owned by this account', 'Core unavailable']) {
    fixture.calls = []
    fixture.request = async () => { throw new Error(message) }
    await assert.rejects(getRuntimeModelConfig('session'), error => error.message === message)
    assert.equal(fixture.calls.length, 1)
  }
})

test('account or world changes cannot display a binding from a stale request', async () => {
  fixture.request = async method => { if (method === 'model.catalog') throw busy(); fixture.token = 'other-account'; return bound }
  await assert.rejects(getRuntimeModelConfig('session'), /Core account changed/)
  fixture.token = 'fixture-account'
  fixture.request = async () => { fixture.origin = 'local'; throw busy() }
  await assert.rejects(getRuntimeModelConfig('session'), /World changed/)
  assert.equal(fixture.calls.at(-1).method, 'model.catalog')
})

test('busy model selection still fails and never turns into a read', async () => {
  fixture.request = async method => { assert.equal(method, 'model.select'); throw busy() }
  await assert.rejects(updateRuntimeModel(43, 'session'), /become idle/)
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.select'])
})

function catalog(id) {
  const current = { id: String(id), aiEntityId: id, label: `Model ${id}`, provider: 'fixture', modelID: `fixture-${id}`, selected: true }
  return { source: 'core', current, options: [current], actors: [] }
}

test('menu reads coalesce per session and expire without replacing a real bind', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  fixture.request = async () => catalog(1)
  const first = getModelMenuConfig('chat')
  assert.equal(getModelMenuConfig('chat'), first)
  await first
  await getModelMenuConfig('chat')
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.options'])
  t.mock.timers.tick(15001)
  await getModelMenuConfig('chat')
  await getModelMenuConfig()
  const binding = getRuntimeModelConfig('chat')
  assert.equal(getModelMenuConfig('chat'), binding)
  await binding
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.options', 'model.options', 'model.options', 'model.catalog'])
})

test('an outdated directory cannot replace a confirmed selection and other sessions refresh', async () => {
  const old = Promise.withResolvers()
  fixture.request = async (method, params) => method === 'model.select' ? catalog(2) : params.sessionId ? catalog(1) : old.promise
  await getModelMenuConfig('other')
  const pending = getModelMenuConfig()
  const saved = await updateRuntimeModel(2)
  old.resolve(catalog(1))
  await pending
  assert.equal(saved.current.aiEntityId, 2)
  assert.equal((await getModelMenuConfig()).current.aiEntityId, 2)
  await getModelMenuConfig('other')
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.options', 'model.options', 'model.select', 'model.options'])
})

test('failed and busy snapshots are not cached and identity changes discard previous results', async () => {
  fixture.request = async () => { throw new Error('Unavailable') }
  await assert.rejects(getModelMenuConfig('chat'), /Unavailable/)
  fixture.request = async method => { if (method === 'model.options') throw busy(); return bound }
  assert.equal((await getModelMenuConfig('chat')).readOnly, true)
  fixture.request = async () => catalog(1)
  assert.equal((await getModelMenuConfig('chat')).current.aiEntityId, 1)
  fixture.token = 'other-test-account'
  fixture.request = async () => catalog(2)
  assert.equal((await getModelMenuConfig('chat')).current.aiEntityId, 2)
  fixture.revision++
  fixture.request = async () => catalog(3)
  assert.equal((await getModelMenuConfig('chat')).current.aiEntityId, 3)
  fixture.origin = 'local'
  fixture.request = async () => bound
  await getModelMenuConfig('chat')
  assert.equal(fixture.calls.at(-1).method, 'model.read')
})

test('failed writes evict the prior menu and never auto-retry a mutation', async () => {
  fixture.request = async () => catalog(1)
  await getModelMenuConfig()
  fixture.request = async () => { throw new Error('outcome unknown') }
  await assert.rejects(updateRuntimeModel(2), /outcome unknown/)
  fixture.request = async () => catalog(2)
  assert.equal((await getModelMenuConfig()).current.aiEntityId, 2)
  assert.deepEqual(fixture.calls.map(call => call.method), ['model.options', 'model.select', 'model.options'])
})

test('only confirmed bindings update mounted menus and account round trips reject old reads', async t => {
  const changes = []
  t.after(subscribeModelBindings((sessionId, config) => changes.push([sessionId, config.current.aiEntityId])))
  fixture.request = async () => catalog(1)
  await getModelMenuConfig('chat')
  await getRuntimeModelConfig('chat')
  fixture.request = async () => catalog(2)
  await updateRuntimeModel(2, 'chat')
  fixture.request = async () => { fixture.revision += 2; return catalog(3) }
  await assert.rejects(getRuntimeModelConfig('chat'), /Core account changed/)
  assert.deepEqual(changes, [['chat', 1], ['chat', 2]])
})
