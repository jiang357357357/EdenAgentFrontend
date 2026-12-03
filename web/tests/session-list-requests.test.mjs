import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AgentRpcError } from '../src/lib/rpc-client.ts'
import { readSessionList } from '../src/lib/session-list-requests.ts'

const rows = (length, offset = 0) => Array.from({ length }, (_, index) => ({ id: String(index + offset) }))

test('session list publishes the first page, retries only a timed-out page and deduplicates', async () => {
  const calls = [], visible = []
  let failed = false
  const result = await readSessionList(async (limit, offset) => {
    calls.push([limit, offset])
    if (!offset) return rows(50)
    assert.equal(visible[0], 50)
    if (!failed) { failed = true; throw new AgentRpcError('RPC execution timeout', undefined, -32008) }
    return rows(13, 49)
  }, () => {}, page => visible.push(page.length))
  assert.deepEqual(calls, [[50, undefined], [50, 50], [50, 50]])
  assert.deepEqual(visible, [50, 13])
  assert.equal(result.length, 62)
  assert.equal(result.at(-1).id, '61')
})

test('older strict servers use the bounded legacy list, and auth errors never trigger fallback', async () => {
  const legacy = await readSessionList(async (limit, offset) => {
    if (offset) throw new AgentRpcError('Invalid request parameters', undefined, -32602)
    return rows(limit === 1000 ? 70 : 50)
  }, () => {})
  assert.equal(legacy.length, 70)
  await assert.rejects(readSessionList(async () => { throw new AgentRpcError('Unauthorized', undefined, -32001) },
    () => {}), /Unauthorized/)
})
