import { useEffect, useState } from "react"
import { ChevronDown, ChevronRight, Database, Package, Puzzle, RotateCcw } from "lucide-react"
import { RuntimeDiagnostics } from '../../components/chat/RuntimeDiagnostics'
import { PromptModeSettings } from './PromptModeSettings'
import { MemoryModelSettings } from './MemoryModelSettings'
import type { Session } from '../../types'
import { listPlugins } from "../../lib/agent-client"
import { useRuntimeOrigin } from "../../lib/use-runtime-origin"
import type { PluginUiContributionInfo } from "../../generated/eden-agent-rpc"

interface AdvancedSettingsProps {
  sessions: Session[]
  activeSessionId?: string
  onOpenSkills?: () => void
  onOpenPlugins?: () => void
  reset: () => void
}

export function AdvancedSettings({ sessions, activeSessionId, onOpenSkills, onOpenPlugins, reset }: AdvancedSettingsProps) {
  const origin = useRuntimeOrigin()
  const [pluginCards, setPluginCards] = useState<PluginUiContributionInfo[]>([])
  useEffect(() => {
    let disposed = false
    void listPlugins()
      .then((plugins) => {
        if (!disposed) {
          setPluginCards(
            plugins
              .filter((plugin) => plugin.enabled)
              .flatMap((plugin) => plugin.uiContributions)
              .filter((item) => item.location === "settings"),
          )
        }
      })
      .catch(() => { if (!disposed) setPluginCards([]) })
    return () => { disposed = true }
  }, [origin])

  return (
    <div className="settings-advanced">
      <PromptModeSettings />
      <RuntimeDiagnostics sessions={sessions} activeSessionId={activeSessionId} />
      {origin === "local" && <details>
        <summary className="settings-row">
          <span><Database />本地记忆模型</span><ChevronDown />
        </summary>
        <MemoryModelSettings />
      </details>}
      <button type="button" className="settings-row" onClick={onOpenSkills} disabled={!onOpenSkills}>
        <span><Package />技能管理</span><ChevronRight />
      </button>
      <button type="button" className="settings-row" onClick={onOpenPlugins} disabled={!onOpenPlugins}>
        <span><Puzzle />插件管理</span><ChevronRight />
      </button>
      {pluginCards.map((item) => (
        <div key={`${item.componentId}:${item.id}`} className={`mt-3 rounded-xl border px-4 py-3 ${item.tone === "success" ? "border-success/30 bg-success-dim" : item.tone === "warning" ? "border-warning/30 bg-warning-dim" : "border-info/30 bg-info-dim"}`}>
          <div className="text-sm font-medium text-text">{item.title}</div>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-text-muted">{item.body}</p>
        </div>
      ))}
      <div className="settings-row">
        <span>恢复桌宠默认设置</span>
        <button type="button" className="settings-change" onClick={reset}>
          <RotateCcw />恢复默认
        </button>
      </div>
    </div>
  )
}
