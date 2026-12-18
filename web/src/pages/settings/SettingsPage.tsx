import { useEffect, useState } from "react"
import {
  ArrowLeft, CheckCircle2, Info, LoaderCircle, MessageSquareText, Minus, Phone,
  Settings, SlidersHorizontal, Sparkles, Square, X,
} from "lucide-react"
import type { ActiveCharacterAction, CoreAssistant } from "../../lib/auth"
import { closeDesktopWindow, minimizeDesktopWindow, toggleMaximizeDesktopWindow } from "../../lib/desktop-window"
import type { Session } from "../../types"
import { AdvancedSettings } from "./AdvancedSettings"
import { InputPanel, PetPanel } from "./PetSettingsPanels"
import { VoiceSettings } from "./VoiceSettings"
import { usePetSettings } from "./usePetSettings"
import "./settings.css"
import "./settings-previews.css"

export { VideoCallModeOptions } from "./VoiceSettings"

interface SettingsPageProps {
  account: string
  sessions?: Session[]
  activeSessionId?: string
  assistant?: CoreAssistant | null
  assistantError?: string
  activeCharacterAction?: ActiveCharacterAction
  onBack?: () => void
  onOpenAssistantSwitcher?: () => void
  onOpenSkills?: () => void
  onOpenPlugins?: () => void
}

const navigationItems = [
  { id: "pet", label: "桌宠", icon: Sparkles },
  { id: "input", label: "对话框", icon: MessageSquareText },
  { id: "voice", label: "语音与通话", icon: Phone },
  { id: "advanced", label: "高级", icon: SlidersHorizontal },
  { id: "about", label: "关于", icon: Info },
] as const

type SettingsSection = typeof navigationItems[number]["id"]

function WindowControls() {
  return (
    <div className="desktop-no-drag settings-window-controls">
      <button
        type="button"
        onClick={() => void minimizeDesktopWindow()}
        className="flex items-center justify-center text-text-muted transition-colors hover:bg-border hover:text-text"
        aria-label="最小化"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => void toggleMaximizeDesktopWindow()}
        className="flex items-center justify-center text-text-muted transition-colors hover:bg-border hover:text-text"
        aria-label="最大化或还原"
      >
        <Square className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void closeDesktopWindow()}
        className="flex items-center justify-center text-text-muted transition-colors hover:bg-danger-solid hover:text-text"
        aria-label="关闭"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export function SettingsPage({
  account,
  sessions = [],
  activeSessionId,
  assistant,
  assistantError,
  activeCharacterAction,
  onBack,
  onOpenAssistantSwitcher,
  onOpenSkills,
  onOpenPlugins,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>("pet")
  const { settings, patchSettings, patchPetScale, reset, saveState, retry } = usePetSettings()
  const [videoSaved, setVideoSaved] = useState<boolean>()
  useEffect(() => {
    if (!videoSaved) return
    const timer = window.setTimeout(() => setVideoSaved(undefined), 1800)
    return () => window.clearTimeout(timer)
  }, [videoSaved])
  const autoSave = activeSection !== "advanced" && activeSection !== "about"
  const saving = saveState === "saving"
  const videoFailed = activeSection === "voice" && videoSaved === false
  const saved = saveState === "saved" || (activeSection === "voice" && videoSaved)
  const title = navigationItems.find(item => item.id === activeSection)?.label
  const controls = { settings, patchSettings, assistant }

  return (
    <div className="theme-page eden-settings" data-standalone={!onBack}>
      <div className="settings-frame">
        <header className={`settings-title${onBack ? "" : " desktop-drag-region"}`}>
          {onBack && (
            <button type="button" onClick={onBack} aria-label="返回" className="settings-back">
              <ArrowLeft />
            </button>
          )}
          <Settings aria-hidden strokeWidth={2.1} />
          <h1>设置</h1>
        </header>
        {!onBack && <WindowControls />}
        <nav className="settings-nav" aria-label="设置分类">
          {navigationItems.map(({ id, icon: Icon, label }) => (
            <button type="button" key={id} aria-pressed={activeSection === id} onClick={() => {
              if (id !== activeSection) setVideoSaved(undefined)
              setActiveSection(id)
            }}>
              <Icon aria-hidden strokeWidth={activeSection === id ? 2.1 : 1.8} />
              {label}
            </button>
          ))}
        </nav>

        <div className={`settings-heading${onBack ? "" : " desktop-drag-region"}`}>
          <h2 id="settings-section-title">{title}</h2>
          {saveState === "failed" ? (
            <button type="button" className="settings-save desktop-no-drag hover:underline" onClick={() => void retry()}>
              <span className="text-danger">保存失败，重试</span>
            </button>
          ) : saveState === "preview" && !videoSaved ? (
            <span role="status" className="settings-save">仅预览</span>
          ) : !videoFailed && (autoSave || (activeSection === "advanced" && (saving || saved))) && (
            <span role="status" className="settings-save">
              {saving ? <LoaderCircle className="animate-spin text-accent" /> : <CheckCircle2 className="text-success" />}
              {saving ? "正在保存" : saved ? "已保存" : "自动保存"}
            </span>
          )}
        </div>

        <section key={activeSection} className="settings-content" aria-labelledby="settings-section-title">
          {activeSection === "pet" && <PetPanel {...controls} patchPetScale={patchPetScale}
            assistantError={assistantError} activeCharacterAction={activeCharacterAction}
            onOpenAssistantSwitcher={onOpenAssistantSwitcher} />}
          {activeSection === "input" && <InputPanel {...controls} />}
          {activeSection === "voice" && <VoiceSettings {...controls} account={account} onSave={setVideoSaved} />}
          {activeSection === "advanced" && <AdvancedSettings sessions={sessions} activeSessionId={activeSessionId}
            onOpenSkills={onOpenSkills} onOpenPlugins={onOpenPlugins} reset={reset} />}
          {activeSection === "about" && (
            <div className="settings-about">
              <img src="/favicon-256.png" alt="" width={80} height={80} />
              <h3>Eden Agent</h3>
              <p>你的本地 AI 伙伴</p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
