export const changes: string[] = []
export const record = async (operation: string) => { changes.push(operation) }
export const listMarketKeys = async () => [{ id: 'test-key', enabled: true, fingerprint: '1234' }]
export const revokeMarketKey = (id: string) => record('key:' + id)
export const listPluginMarketSources = async () => [{ id: 'source', name: '测试来源' }]
export const listPluginMarketReleases = async () => []
export const removePluginMarketSource = (id: string) => record('source:' + id)
export const uninstallPlugin = (id: string) => record('plugin:' + id)
export const listConnectors = async () => []
export const listConnectorCatalog = async () => ({ connectors: [{ key: 'sample', name: '示例连接器' }] })
const skill = {
  getSkillDetails: async () => ({ content: '测试技能说明', files: [] }),
  uninstallSkill: (name: string) => record('skill:' + name),
}
export const useSkillClient = () => skill
const credential = { configured: true, supported: true, generation: 'sample' }
const permissions = {
  worker: { available: true }, generation: 'sample', revision: 1,
  permissions: [{ key: 'chat', allowed: true, capability: '读取消息' }, { key: 'files', allowed: false, capability: '文件' }],
}
export async function rpcRequestForOrigin(_origin: string, method: string, params: { id: string; decisions?: { key: string; allowed: boolean }[] }) {
  if (!method.endsWith('.read')) {
    const decision = params.decisions?.[0]
    await record([method, params.id, ...(decision ? [decision.key, decision.allowed] : [])].join(':'))
  }
  return method.includes('credential') ? credential : permissions
}
function unexpected() { throw new Error('Unexpected host call') }
export { unexpected as createConnector, unexpected as updateConnector, unexpected as addMarketKey,
  unexpected as addPluginMarketSource, unexpected as inspectPluginMarketRelease, unexpected as refreshPluginMarketSource,
  unexpected as enablePlugin, unexpected as setPluginPermissions }
