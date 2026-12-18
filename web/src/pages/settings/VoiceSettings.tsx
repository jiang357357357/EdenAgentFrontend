import { useEffect, useState } from "react"
import { Image, LoaderCircle, Mic, UserRound, Video, Volume2 } from "lucide-react"
import { useVoiceCallPreferences, useVoiceCallScene } from "../../components/chat/input/hooks/useVoiceCallView"
import { VoiceCallPortrait, VoiceCallScene } from "../../components/chat/input/VoiceCallPortrait"
import "../../components/chat/input/voice-conversation.css"
import { resolveWorkbenchStorageKey } from "../../components/workbench/use-workbench"
import type { CoreAssistant } from "../../lib/auth"
import { useRuntimeOrigin } from "../../lib/use-runtime-origin"
import { ChoiceRow, ToggleRow } from "./SettingsControls"
import type { PetControls } from "./usePetSettings"

interface VideoCallProps {
  assistant?: CoreAssistant | null
  onSave?: (success: boolean) => void
}

export function VideoCallModeOptions({ workbench, assistant, onSave }: VideoCallProps & { workbench: string }) {
  const { view, save, storageError } = useVoiceCallPreferences(workbench)
  const { scene, sceneKey, onFailure } = useVoiceCallScene(view, assistant)
  const name = assistant?.name || assistant?.character?.name || "默认角色"
  return (
    <>
      <div className="settings-call-preview" data-view={scene ? "memory-lobby" : "portrait"}
        role="img" aria-label={`${name}的视频电话预览`}>
        <div inert>
          {scene ? <VoiceCallScene key={sceneKey} asset={scene} onFailure={onFailure} preview />
            : <VoiceCallPortrait assistant={assistant} name={name} />}
        </div>
        <div className="settings-call-name">
          <strong>{name}</strong>
          <span>00:12</span>
        </div>
        <div className="settings-call-caption">
          <div aria-hidden>
            {[6, 13, 20, 10, 17, 25, 15, 8, 18, 12, 6].map((height, i) => (
              <i key={i} style={{ height, animationDelay: `${-i * 0.21}s` }} />
            ))}
          </div>
          老师，听得见吗？
        </div>
      </div>
      <ChoiceRow label="视频电话模式" icon={Video} value={view}
        options={[
          { value: "memory-lobby", label: "记忆大厅", icon: Image },
          { value: "portrait", label: "角色特写", icon: UserRound },
        ]}
        onChange={next => {
          const success = save({ view: next })
          onSave?.(success)
        }} />
      {view === "memory-lobby" && !scene && (
        <p className="settings-fallback">当前角色的记忆大厅不可用，通话时将显示角色特写。</p>
      )}
      {storageError && <p role="alert" className="pb-3 text-xs text-danger">视频电话偏好未能保存到本机</p>}
    </>
  )
}

function VideoCallSettings({ account, ...props }: VideoCallProps & { account: string }) {
  const origin = useRuntimeOrigin()
  const [workbench, setWorkbench] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setWorkbench(undefined)
    void resolveWorkbenchStorageKey(origin, account).then(
      key => { if (active) setWorkbench(key) },
      () => { if (active) setWorkbench('') },
    )
    return () => { active = false }
  }, [origin, account, attempt])
  if (workbench === undefined) return (
    <div className="settings-call-preview grid place-items-center" role="status" aria-label="正在加载通话预览">
      <LoaderCircle className="animate-spin" />
    </div>
  )
  if (!workbench) return (
    <div role="alert" className="flex items-center justify-between border-t border-border px-2 py-5 text-sm text-danger">
      无法读取视频电话模式
      <button type="button" className="text-accent hover:underline" onClick={() => setAttempt(value => value + 1)}>重试</button>
    </div>
  )
  return <VideoCallModeOptions key={workbench} workbench={workbench} {...props} />
}

export function VoiceSettings({ settings, patchSettings, ...props }: PetControls & VideoCallProps & { account: string }) {
  return (
    <div className="settings-voice">
      <VideoCallSettings {...props} />
      <ToggleRow icon={Mic} label="语音输入" value={settings.voiceInputEnabled}
        onChange={voiceInputEnabled => patchSettings({ voiceInputEnabled })} />
      <ChoiceRow label="语音合成范围" icon={Volume2} value={settings.ttsMode}
        options={[
          { value: "none", label: "关闭" },
          { value: "text_only", label: "仅对话" },
          { value: "all", label: "全部内容" },
        ]}
        onChange={ttsMode => patchSettings({ ttsMode })} />
    </div>
  )
}
