import { AgentRpcError } from './rpc-client'

const pageSize = 50

async function readPage<T>(request: () => Promise<T>, assertCurrent: () => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    assertCurrent()
    try {
      const result = await request()
      assertCurrent()
      return result
    } catch (error) {
      const retryable = error instanceof AgentRpcError
        ? error.code === -32008 || error.code === -32029
        : error instanceof Error && error.message.startsWith('RPC session.list timed out')
      if (!retryable || attempt >= 2) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
}

export async function readSessionList<T extends { id: string }>(
  request: (limit: number, offset?: number) => Promise<T[]>, assertCurrent: () => void, onPage?: (items: T[]) => void,
): Promise<T[]> {
  const loaded = new Map<string, T>()
  for (let offset = 0; ; offset += pageSize) {
    let page: T[]
    try {
      page = await readPage(() => request(pageSize, offset || undefined), assertCurrent)
    } catch (error) {
      // Older paired servers reject the optional offset field.
      if (!offset || !(error instanceof AgentRpcError) || error.code !== -32602) throw error
      return readPage(() => request(1000), assertCurrent)
    }
    const before = loaded.size
    for (const session of page) loaded.set(session.id, session)
    onPage?.(page)
    if (page.length < pageSize) return [...loaded.values()]
    if (loaded.size === before) throw new Error('会话列表分页没有更新，请重新同步')
  }
}
