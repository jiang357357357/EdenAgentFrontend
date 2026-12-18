import { LoaderCircle, RefreshCw } from 'lucide-react'
import { usePromptMode } from '../../lib/use-prompt-mode'
import { ToggleRow } from './SettingsControls'

export function PromptModeSettings() {
  const mode = usePromptMode()
  return (
    <div>
      <ToggleRow label="超限模式" value={mode.value.enabled}
        title="为当前世界和账号的角色对话添加内置系统提示。保存后从下一轮生效，不改变工具审批权限。"
        disabled={!mode.ready || mode.saving} onChange={enabled => mode.change({ enabled })} />
      {mode.error && <p role="alert" className="mb-2 whitespace-pre-wrap break-words text-xs text-danger">{mode.error}</p>}
      {(mode.dirty || mode.saving || mode.error) && (
        <div className="flex flex-wrap items-center gap-3 pb-4">
          <span role="status" className="mr-auto text-xs text-text-muted">
            {mode.saving ? '正在保存…' : mode.dirty ? '有未保存修改，从下一轮对话生效' : '尚未读取配置'}
          </span>
          <button type="button" disabled={mode.saving} onClick={mode.reload}
            className="flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs text-text-muted disabled:opacity-50">
            <RefreshCw size={14} />重新读取
          </button>
          <button type="button" onClick={() => void mode.save()} disabled={!mode.ready || mode.saving || !mode.dirty}
            className="flex h-9 items-center gap-2 rounded-lg bg-accent px-3 text-xs text-on-accent disabled:opacity-50">
            {mode.saving && <LoaderCircle size={14} className="animate-spin" />}保存并应用
          </button>
        </div>
      )}
    </div>
  )
}
