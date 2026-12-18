import { useMemo } from 'react'
import type { SkillInfo, JsonValue } from '@eden/api'
import { rpcRequest as defaultRequest } from './rpc-transport'
import { useScopedRpc } from './use-scoped-rpc'

export type InstalledSkill = {
  workspaceRoot?: string
  id: string
  skillName: string
  displayName: string
  description: string
  scope: "system" | "user" | "project" | "role" | "session" | "channel"
  standalone?: boolean
  sourceType: "builtin" | "local" | "git" | "archive" | "marketplace" | "generated"
  sourceUri?: string
  sourceRef?: string
  sourceSubpath?: string
  version?: string
  enabled: boolean
  trustStatus: "trusted" | "blocked"
  builtin: boolean
  discovered?: boolean
  available: boolean
  tools?: string[]
  codeToolNames?: string[]
  profiles?: string[]
  channels?: SkillInfo['channels']
  scopeMismatch?: SkillInfo['scopeMismatch']
  permissions?: string[]
  modelInvocable?: boolean
  defaultPrompt?: string
  contentHash?: string
  totalBytes?: number
  missingTools?: string[]
  installedAt?: string
  updatedAt?: string
  shadowed?: boolean
  shadowedSources?: { scope: string; workspaceRoot: string; source: { type: string; uri: string; ref: string; subpath: string } }[]
  toolConflicts?: { name: string; identities: string[] }[]
}

export type SkillDetails = InstalledSkill & {
  content: string
  files: string[]
  manifest: Record<string, unknown>
}

export type SkillPreview = {
  previewID: string
  skillName: string
  displayName: string
  description: string
  version: string
  scope: "user" | "project"
  source: { type: "local" | "git"; uri: string; ref: string; subpath: string }
  tools: string[]
  profiles: string[]
  channels?: SkillInfo['channels']
  modelInvocable: boolean
  contentHash: string
  fileCount: number
  totalBytes: number
  expiresAt: number
  replaceInstallationID?: string | null
  warnings?: string[]
}

export function createSkillClient(rpcRequest: typeof defaultRequest = defaultRequest, sessionId?: string) {
const session = sessionId ? { sessionId } : {}
async function listSkills() {
  return (await rpcRequest("skill.list", session)).map(mapSkillInfo)
}

function mapSkillInfo(skill: SkillInfo): InstalledSkill {
  const sourceType = (["builtin", "local", "git", "archive", "marketplace", "generated"] as const)
    .find((value) => value === skill.sourceType) ?? "local"
  const scope = (["system", "user", "project", "role", "session", "channel"] as const).find((value) => value === skill.scope) ?? "user"
  const manifest = skill.manifest && typeof skill.manifest === "object" && !Array.isArray(skill.manifest)
    ? skill.manifest as Record<string, JsonValue>
    : {}
  const source = manifest.source && typeof manifest.source === "object" && !Array.isArray(manifest.source)
    ? manifest.source as Record<string, JsonValue>
    : {}
  return {
    id: skill.name,
    standalone: skill.standalone,
    workspaceRoot: typeof manifest.workspaceRoot === "string" ? manifest.workspaceRoot : "",
    skillName: skill.name,
    displayName: skill.displayName || skill.name,
    description: skill.description,
    scope,
    sourceType,
    sourceUri: typeof source.uri === "string" ? source.uri : undefined,
    sourceRef: typeof source.ref === "string" ? source.ref : undefined,
    sourceSubpath: typeof source.subpath === "string" ? source.subpath : undefined,
    version: skill.version,
    enabled: skill.enabled,
    trustStatus: "trusted",
    builtin: sourceType === "builtin",
    discovered: skill.manifest.discovered === true,
    available: skill.available,
    tools: skill.tools,
    codeToolNames: skill.codeTools?.map(tool => tool.name),
    profiles: skill.profiles,
    channels: skill.channels,
    scopeMismatch: skill.scopeMismatch,
    permissions: skill.permissions,
    modelInvocable: skill.modelInvocable,
    defaultPrompt: skill.defaultPrompt,
    contentHash: skill.contentHash,
    totalBytes: Number(skill.totalBytes),
    missingTools: skill.missingTools,
    shadowedSources: skill.shadowedSources,
    toolConflicts: skill.toolConflicts,
  }
}

async function getSkillDetails(id: string, expected?: InstalledSkill) {
  const skill = await rpcRequest("skill.read", { ...session, name: id, ...(expected ? { expectedContentHash: expected.contentHash, expectedWorkspaceRoot: expected.workspaceRoot } : {}) })
  return { ...mapSkillInfo(skill), content: skill.content ?? "", files: skill.files,
    manifest: skill.manifest && typeof skill.manifest === "object" && !Array.isArray(skill.manifest)
      ? skill.manifest as Record<string, unknown> : {} } satisfies SkillDetails
}

function inspectSkill(input: {
  sourceType: "local" | "git"
  sourceUri: string
  sourceRef?: string
  sourceSubpath?: string
  scope: "user" | "project"
}) {
  return rpcRequest("skill.inspect", { ...input, ...(input.scope === 'project' ? session : {}) }).then((preview): SkillPreview => ({
    previewID: preview.previewID,
    skillName: preview.skillName,
    displayName: preview.displayName,
    description: preview.description,
    version: preview.version,
    scope: preview.scope === "project" ? "project" : "user",
    source: {
      type: preview.source.type === "git" ? "git" : "local",
      uri: preview.source.uri,
      ref: preview.source.ref,
      subpath: preview.source.subpath,
    },
    tools: preview.tools,
    profiles: preview.profiles,
    channels: preview.channels,
    modelInvocable: preview.modelInvocable,
    contentHash: preview.contentHash,
    fileCount: Number(preview.fileCount),
    totalBytes: Number(preview.totalBytes),
    expiresAt: Number(preview.expiresAt),
    warnings: preview.warnings,
  }))
}

async function installSkill(previewID: string, scope: 'user' | 'project' = 'user') {
  const skill = await rpcRequest("skill.install_preview", { previewId: previewID, ...(scope === 'project' ? session : {}) })
  return mapSkillInfo(skill)
}

function mutationScope(expected?: InstalledSkill) {
  if (!expected) return {}
  return { ...(['system', 'user'].includes(expected.scope) ? {} : session),
    expectedContentHash: expected.contentHash, expectedWorkspaceRoot: expected.workspaceRoot }
}

function setSkillEnabled(id: string, enabled: boolean, expected?: InstalledSkill) {
  const params = { ...mutationScope(expected), name: id, enabled }
  return rpcRequest("skill.enable", params).then(mapSkillInfo)
}

function uninstallSkill(id: string, expected?: InstalledSkill) {
  const params = { ...mutationScope(expected), name: id }
  return rpcRequest("skill.uninstall", params)
}

  const refreshCatalog = () => rpcRequest('skill.refresh', session)
  const catalogStatus = () => rpcRequest('skill.catalog_status', session)
  const listTools = () => rpcRequest('tool.list', session)
  return { listSkills, listTools, getSkillDetails, inspectSkill, installSkill, setSkillEnabled, uninstallSkill, refreshCatalog, catalogStatus }
}

export const { listSkills, getSkillDetails, inspectSkill, installSkill, setSkillEnabled, uninstallSkill } = createSkillClient()

export function useSkillClient(sessionId?: string) {
  const request = useScopedRpc()
  return useMemo(() => createSkillClient(request, sessionId), [request, sessionId])
}
