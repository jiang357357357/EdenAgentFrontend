import { useLayoutEffect, useRef, useState } from "react"
import { ArrowUp, ChevronRight, MessageSquareText, Monitor, Move } from "lucide-react"
import { resolveAssistantAppearance } from "../../components/character/assistant-appearance"
import { DesktopPetStage } from "../../components/desktop-pet"
import { resolveCoreAssetUrl, type CoreAssistant } from "../../lib/auth"
import { DesktopPositionPreview, type PetPreviewProps } from "./DesktopPositionPreview"
import { RangeControl, ToggleRow } from "./SettingsControls"
import type { PetControls } from "./usePetSettings"

interface IdentityProps { assistant?: CoreAssistant | null }

function Identity({ assistant }: IdentityProps) {
  const { costume } = resolveAssistantAppearance(assistant)
  const character = assistant?.character
  const name = assistant?.name || character?.name || "默认角色"
  const avatar = resolveCoreAssetUrl(costume?.avatar_url || character?.avatar_url || character?.default_standing_image_url)
  const mode = character?.visual_preference === "spine" ? "Spine" : character?.visual_preference === "dynamic" ? "动态立绘" : "静态立绘"
  return (
    <span className="settings-identity" title={character ? `${name} · 立绘模式 ${mode}` : name}>
      <img src={avatar || "/favicon-256.png"} alt="" draggable={false}
        onError={event => { if (event.currentTarget.getAttribute("src") !== "/favicon-256.png") event.currentTarget.src = "/favicon-256.png" }} />
      <strong className="truncate">{name}</strong>
    </span>
  )
}

interface PetPanelProps extends PetPreviewProps {
  onOpenAssistantSwitcher?: () => void
  patchPetScale: (value: number) => void
}

export function PetPanel({ patchPetScale, onOpenAssistantSwitcher, ...props }: PetPanelProps) {
  const [positioning, setPositioning] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (positioning) stage.current?.scrollIntoView({ block: "nearest" })
  }, [positioning])
  const { settings, patchSettings, assistant, assistantError, activeCharacterAction } = props
  const { petScale, alwaysOnTop, transparentWindow, clickThrough, characterDraggable } = settings
  return (
    <div className="settings-split">
      <div className="settings-stage" data-positioning={positioning} ref={stage}>
        <div className="settings-caption"><Monitor aria-hidden />{positioning ? "位置调整" : "桌宠预览"}</div>
        {positioning ? <DesktopPositionPreview {...props} /> : (
          <div className="settings-pet-stage">
            {/* Fit the whole character even at 200%. Position mode uses the exact desktop scale. */}
            <div className="settings-pet" style={{ transform: `scale(${Math.sqrt(petScale / 200)})` }}>
              <DesktopPetStage assistant={assistant} assistantError={assistantError}
                activeCharacterAction={activeCharacterAction} settings={settings} inputCollapsed={false}
                surface="character" preview />
            </div>
          </div>
        )}
        <button type="button" className="settings-position-toggle" onClick={() => setPositioning(!positioning)}
          aria-expanded={positioning}>
          {positioning ? <><Monitor />返回预览</> : <><Move />调整位置</>}
        </button>
      </div>
      <div className="settings-items">
        <div className="settings-row">
          <Identity assistant={assistant} />
          <button type="button" className="settings-change" onClick={onOpenAssistantSwitcher}
            disabled={!onOpenAssistantSwitcher} aria-label="更换角色">
            更换<ChevronRight />
          </button>
        </div>
        <RangeControl label="角色缩放" min={70} max={200} value={petScale} onChange={patchPetScale} />
        <ToggleRow label="窗口置顶" value={alwaysOnTop} onChange={value => patchSettings({ alwaysOnTop: value })} />
        <ToggleRow label="透明背景" value={transparentWindow} onChange={value => patchSettings({ transparentWindow: value })} />
        <ToggleRow label="点击穿透" value={clickThrough} disabled={characterDraggable}
          title={characterDraggable ? "请先关闭拖动角色移动" : "对话框和气泡仍可点击"}
          onChange={value => patchSettings({ clickThrough: value })} />
        <ToggleRow label="拖动角色移动" value={characterDraggable}
          onChange={value => patchSettings(value ? { characterDraggable: true, clickThrough: false } : { characterDraggable: false })} />
      </div>
    </div>
  )
}

const inputRanges = [
  ["inputWidth", "宽度", 10, 100], ["inputHeight", "高度", 12, 32],
  ["inputFontScale", "字体大小", 70, 140], ["inputOpacity", "不透明度", 30, 100],
] as const

export function InputPanel({ assistant, settings, patchSettings }: IdentityProps & PetControls) {
  const { inputWidth, inputHeight, inputFontScale, inputOpacity, showInput } = settings
  return (
    <div className="settings-split">
      <div className="settings-stage settings-chat-stage">
        <div className="settings-caption"><MessageSquareText aria-hidden />对话框预览</div>
        {showInput ? (
          <div className="settings-chat" style={{
            width: `${55 + inputWidth * 0.37}%`,
            fontSize: `${inputFontScale}%`,
            backgroundColor: `color-mix(in srgb, var(--color-overlay) ${inputOpacity}%, transparent)`,
          }}>
            <Identity assistant={assistant} />
            <p style={{ minHeight: inputHeight * 3 }}>老师，现在方便说话吗？</p>
            <div><span className="truncate">输入消息…</span><ArrowUp /></div>
          </div>
        ) : <span className="text-sm text-text-muted">对话框已隐藏</span>}
      </div>
      <div className="settings-items">
        <ToggleRow label="显示对话框" value={showInput} onChange={value => patchSettings({ showInput: value })} />
        {inputRanges.map(([key, label, min, max]) => (
          <RangeControl key={key} label={label} value={settings[key]} min={min} max={max} disabled={!showInput}
            onChange={value => patchSettings({ [key]: value })} />
        ))}
      </div>
    </div>
  )
}
