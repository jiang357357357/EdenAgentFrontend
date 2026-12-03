import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const rpcClientSource = await readFile(new URL("../src/lib/rpc-client.ts", import.meta.url), "utf8")
const participantSource = await readFile(new URL("../src/lib/session-participants.ts", import.meta.url), "utf8")
const modelSource = await readFile(new URL("../src/lib/runtime-model-client.ts", import.meta.url), "utf8")
const [appSource, pageSource, authSource, runtimeHookSource, transportSource, clientSource, generatedSource, sidebarSource, chatPageSource, configurationPageSource, localCharacterSource] = await Promise.all([
  readFile(new URL("../src/App.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/pages/origin/OriginSelectionPage.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/auth.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/hooks/useSessionRuntime.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/rpc-transport.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/agent-client.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/generated/eden-agent-rpc.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/components/layout/Sidebar.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/components/workbench/AgentWorkbench.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/pages/configuration/ConfigurationPage.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/local-character.ts", import.meta.url), "utf8"),
])

test("main windows choose an origin before Core authentication", () => {
  const renderSource = appSource.slice(appSource.lastIndexOf("\n  if (runtimeOrigin === null)"))
  assert.match(appSource, /const runtimeReady = authStatus === "authenticated" && \(isAuxiliaryWindow \|\| runtimeOrigin !== null\)/)
  assert.match(appSource, /useSessionRuntime\(runtimeReady,/)
  assert.match(renderSource, /if \(runtimeOrigin === null\)/)
  assert.match(renderSource, /<OriginSelectionPage key="runtime-origin" onSelect=\{handleRuntimeOriginSelect\}/)
  assert.ok(renderSource.indexOf('<OriginSelectionPage') < renderSource.indexOf('<StartupEntrance'))
  assert.match(appSource, /const handleRuntimeOriginSelect = \(origin: RuntimeOrigin\) => \{\s*if \(runtimeOrigin === null\) setEntranceFinished\(false\)/)
  assert.ok(renderSource.indexOf("if (runtimeOrigin === null)") < renderSource.indexOf('if (authStatus === "checking")'))
  assert.ok(renderSource.indexOf('if (authStatus === "checking")') < renderSource.indexOf('if (authStatus !== "authenticated")'))
})

test("origin choice presents the two explicit runtime destinations", () => {
  assert.match(pageSource, /你来自哪里？/)
  assert.match(pageSource, /name: "伊甸园"[\s\S]*?action: "连接 Mon"/)
  assert.match(pageSource, /name: "尘世"[\s\S]*?action: "本地部署"/)
  assert.match(pageSource, /aria-pressed=\{isSelected\}/)
  assert.match(pageSource, /onClick=\{\(\) => onSelect\(choice\.origin\)\}/)
  assert.match(pageSource, /event\.key === "Enter" && selected/)
})

test("logging out clears the origin so the next login asks again", () => {
  assert.match(authSource, /export function clearAuth\(options:[\s\S]*?if \(!options\.preserveRuntimeOrigin\) clearRuntimeOrigin\(\)/)
})

test("only Local mode supplies the left navigation with an entry to local runtime configuration", () => {
  assert.match(sidebarSource, /\{onOpenConfiguration && <ActivityButton label="配置"[\s\S]*?onClick=\{onOpenConfiguration\}/)
  assert.match(chatPageSource, /<ActivityRail[\s\S]*?onOpenConfiguration=\{onOpenConfiguration\}/)
  assert.match(appSource, /const handleOpenConfiguration = \(\) => \{[\s\S]*?setActivePage\("configuration"\)/)
  assert.match(appSource, /const openLocalConfiguration = runtimeOrigin === "local" \? handleOpenConfiguration : undefined/)
  assert.match(appSource, /onOpenConfiguration=\{openLocalConfiguration\}/)
  assert.match(configurationPageSource, /尘世配置/)
  assert.match(configurationPageSource, /saveLocalRuntimeConfig\(form\)/)
  assert.match(configurationPageSource, /testLocalRuntimeConfig\(form\)/)
  assert.match(configurationPageSource, /label: "角色配置"/)
  assert.match(configurationPageSource, /saveLocalCharacterConfig\(snapshot\)/)
})

test("the selected origin is negotiated with the TypeScript host", () => {
  assert.match(generatedSource, /export \{ EdenAgentRpcClient \} from/)
  assert.match(rpcClientSource, /runtimeOrigin: RuntimeOrigin = 'mon'/)
  assert.match(transportSource, /next\.connect\(\s*websocketUrl,\s*token,\s*"dev",\s*requestedOrigin,/)
  assert.match(transportSource, /initialized\.runtimeOrigin !== requestedOrigin/)
  assert.match(transportSource, /connectedOrigin !== requestedOrigin/)
  assert.match(transportSource, /VITE_EDEN_AGENT_MON_BASE_URL/)
  assert.match(transportSource, /VITE_EDEN_AGENT_LOCAL_BASE_URL/)
  assert.match(transportSource, /origin === "local" \? "http:\/\/127\.0\.0\.1:40093" : "http:\/\/127\.0\.0\.1:40092"/)
  assert.match(transportSource, /connectionGeneration/)
  assert.match(transportSource, /const cacheKey = `\$\{origin\}:\$\{revision\}:\$\{blobId\}`/)
  assert.match(appSource, /addEventListener\("storage", handleStorage\)/)
  assert.match(appSource, /edenagent:runtime-origin-changed/)
})

test("local mode uses the environment model and local identity without Core lookups", () => {
  assert.match(appSource, /if \(runtimeOrigin === "local"\)[\s\S]*?setAuthStatus\("authenticated"\)/)
  assert.doesNotMatch(runtimeHookSource, /getStoredToken|verifyAuth/)
  assert.match(appSource, /if \(runtimeOrigin === "local"\)[\s\S]*?setCurrentAssistant\(localAssistant\)/)
  assert.match(participantSource, /identity.origin === "local"[\s\S]*?assistantName: localCharacter\.name/)
  assert.match(modelSource, /origin === 'local'[\s\S]*?'model.read'/)
  assert.match(modelSource, /本地模式不通过 Core 模型目录切换模型/)
  assert.match(participantSource, /profile: localCharacterParticipantProfile\(localCharacter\)/)
  assert.match(localCharacterSource, /system_prompt: normalized\.systemPrompt/)
  assert.match(appSource, /updateSessionParticipants\(\[LOCAL_ASSISTANT_ID\]\)/)
})
