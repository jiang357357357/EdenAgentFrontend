import { StrictMode, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { changes, record } from "./confirmation-host"
import { SharedWorkspaceDevices } from "../../src/components/shared-workspace/SharedWorkspaceDevices"
import { SharedWorkspaceMembers } from "../../src/components/shared-workspace/SharedWorkspaceMembers"
import { SharedWorkspaceHistory } from "../../src/components/shared-workspace/SharedWorkspaceHistory"
import { ConnectorCredential } from "../../src/pages/connectors/ConnectorCredential"
import { ConnectorPermissions } from "../../src/pages/connectors/ConnectorPermissions"
import { ConnectorPage } from "../../src/pages/connectors/ConnectorPage"
import { SkillManagement } from "../../src/pages/skills/SkillManagement"
import { SkillInstallDialog } from "../../src/pages/skills/SkillInstallDialog"
import { PluginMarket } from "../../src/pages/plugins/PluginMarket"
import { InstalledPlugins } from "../../src/pages/plugins/InstalledPlugins"
import { ChatToolbarPopover } from "../../src/components/chat/ChatToolbarPopover"
import { BaseThemeSelect } from "../../src/components/chat/BaseThemeSelect"
import { SelfAwakeMetricsPopover } from "../../src/pages/self-awake/SelfAwakeMetricsPopover"
import { selfAwakeUsage } from "../../src/lib/self-awake-metrics"
import "../../src/index.css"

const device = { name: "测试电脑", deviceId: "device-2", local: false, revoked: false }
const file = { fileId: "file", path: "计划.md", deleted: false, revision: 5, size: 32 }
const plugin = {
  id: "test-plugin", name: "插件示例", description: "", version: "1.0.0", revision: "a".repeat(64),
  enabled: true, sourceType: "local", sourceUri: "", versions: [], manifest: {}, createdAt: 0, updatedAt: 0,
  permissionGrants: [], components: [], permissions: [], trustState: "", uiContributions: [],
}
const skill = {
  id: "test-skill", displayName: "技能示例", sourceType: "local", skillName: "test", description: "",
  scope: "user", enabled: true, trustStatus: "trusted", builtin: false, available: true,
} as const
const run = async (action: () => Promise<unknown>) => { await action(); return true }
const refresh = async () => {}
Object.assign(window, { changes })

function Fixture() {
  const [install, setInstall] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const [theme, setTheme] = useState(false)
  return <main>
    <div ref={anchor}>
      <button onClick={() => setTheme(!theme)}>主题</button>
      {theme && <ChatToolbarPopover anchor={anchor} label="主题" className="w-72 p-4" onClose={() => setTheme(false)}>
        <BaseThemeSelect value="cream" onChange={() => {}} />
      </ChatToolbarPopover>}
    </div>
    <SelfAwakeMetricsPopover duration="两分钟" usage={selfAwakeUsage({}, "test")} reading={false} error="" cardClassName="" />
    <SharedWorkspaceDevices devices={[device]} busy={false} expanded onRevoke={id => record("device:" + id)} />
    <SharedWorkspaceMembers members={[{ ...device, role: "viewer" }]} busy={false} canManage onSet={refresh} onRemove={id => record("member:" + id)} />
    <SharedWorkspaceHistory files={[file]} versions={[{ ...file, deleted: true, revision: 4 }]} fileId={file.fileId}
      busy={false} loading={false} canWrite onSelect={refresh} onRestore={(id, revision) => record("restore:" + id + ":" + revision)} />
    <ConnectorCredential id="test" />
    <ConnectorPermissions id="test" revisionHint="rev1" />
    <section aria-label="技能管理"><SkillManagement skill={skill} onChanged={refresh} /></section>
    <InstalledPlugins plugins={[plugin]} loading={false} busy={false} run={run} active onChanged={refresh} />
    <PluginMarket busy={false} onPreview={refresh} onChanged={refresh} run={run} />
    <button onClick={() => setInstall(true)}>安装技能</button>
    {install && <SkillInstallDialog onClose={() => setInstall(false)} onInstalled={refresh} />}
    <ConnectorPage onBack={refresh} />
  </main>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
