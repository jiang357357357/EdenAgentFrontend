import { useLayoutEffect, useRef } from "react"
import { usePopupDismiss } from "../../feedback/use-popup-dismiss"
import { navigateMenu } from "../../feedback/menu-navigation"
import { ModelSelectionMenu } from "./ModelSelectionMenu"
import { ShieldAlert } from "lucide-react"

import type { RuntimeModelConfig, RuntimeModelOption, ModelSelectionTarget } from "../../../lib/agent-client"
import { cn } from "../../../lib/utils"
import type { PermissionMode } from "../../../types"
import { CommandExecutionSettings } from "./CommandExecutionSettings"
import { PromptModeMenuItem } from "./PromptModeMenuItem"

export const permissionOptions: Array<{ mode: PermissionMode; label: string; description: string }> = [
  { mode: "restricted", label: "受限审批", description: "写入、命令等操作按授权规则确认" },
  { mode: "full_access", label: "命令审批", description: "自动允许其他工具，终端命令按授权规则确认" },
  { mode: "takeover", label: "完全访问", description: "自动允许工具和终端命令；本机执行时使用当前系统账号权限" },
]

interface ChatInputMenusProps {
  onClose?(): void
  sessionId?: string
  hideComposerFooter: boolean
  modelConfig: RuntimeModelConfig | null
  modelError: string | null
  modelLoading: boolean
  modelMenuOpen: boolean
  modelSubmitting: string | null
  onSelectModel: (option: RuntimeModelOption, target?: ModelSelectionTarget) => void
  onSelectPermission: (mode: PermissionMode) => void
  overlay: boolean
  permissionMenuOpen: boolean
  permissionMode: PermissionMode
  permissionSubmitting: PermissionMode | null
}

export function ChatInputMenus({
  onClose,
  sessionId,
  hideComposerFooter,
  modelConfig,
  modelError,
  modelLoading,
  modelMenuOpen,
  modelSubmitting,
  onSelectModel,
  onSelectPermission,
  overlay,
  permissionMenuOpen,
  permissionMode,
  permissionSubmitting,
}: ChatInputMenusProps) {
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (permissionMenuOpen || modelMenuOpen) panel.current?.focus({ preventScroll: true })
  }, [permissionMenuOpen, modelMenuOpen])
  const trigger = permissionMenuOpen ? "permission" : "model"
  usePopupDismiss(panel, () => panel.current?.parentElement?.querySelector<HTMLElement>(`[data-composer-trigger="${trigger}"]`) ?? null,
    () => onClose?.(), Boolean(onClose && (permissionMenuOpen || modelMenuOpen)))
  return (
    <>
      {permissionMenuOpen && (
        <div
          role="menu" tabIndex={-1} ref={panel} aria-label="权限模式" onKeyDown={navigateMenu}
          className={cn(
            "eden-menu surface-scrollbars absolute outline-none z-30 w-[17.5rem] overflow-y-auto",
            hideComposerFooter ? "bottom-[2.2vh] left-[2.2vh] max-w-[calc(100%-4.4vh)] max-h-[calc(100%-4.4vh)]" : "bottom-[7.3vh] left-[min(7.6vh,10%)] max-h-[65vh] max-w-[89%]",
            overlay && "eden-menu-overlay",
          )}
        >
          {permissionOptions.map((option) => {
            const active = option.mode === permissionMode
            const saving = permissionSubmitting === option.mode
            return (
              <button
                key={option.mode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                disabled={permissionSubmitting !== null}
                onClick={() => onSelectPermission(option.mode)}
                className={cn(
                  "flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors disabled:cursor-wait disabled:opacity-70",
                  active
                    ? overlay ? "bg-warning/12 text-warning" : "bg-warning-dim text-warning"
                    : overlay ? "text-text hover:bg-highlight/8 hover:text-text" : "text-text-muted hover:bg-bg hover:text-text",
                )}
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{saving ? "正在切换..." : option.label}</span>
                  <span className="mt-0.5 block text-xs opacity-75">{option.description}</span>
                </span>
              </button>
            )
          })}
          <PromptModeMenuItem overlay={overlay} />
          <CommandExecutionSettings sessionId={sessionId} />
        </div>
      )}

      {modelMenuOpen && (
        <div
          role="menu" tabIndex={-1} ref={panel} aria-label="模型选择" onKeyDown={navigateMenu}
          className={cn(
            "eden-menu surface-scrollbars absolute outline-none z-30 w-[20rem] overflow-y-auto",
            hideComposerFooter
              ? "bottom-[2.2vh] right-[2.2vh] max-h-[calc(100%-4.4vh)] max-w-[calc(100%-4.4vh)]"
              : "bottom-[7.3vh] right-[min(8.3vh,10%)] max-h-[38vh] max-w-[89%]",
            overlay && "eden-menu-overlay",
          )}
        >
          {modelError && <div className={cn("px-3 py-2 text-xs", overlay ? "text-danger" : "text-danger")}>{modelError}</div>}
          {modelLoading && !modelConfig ? (
            <div className={cn("px-3 py-3 text-sm", overlay ? "text-text" : "text-text-muted")}>正在读取模型...</div>
          ) : modelConfig?.options.length ? (
            <ModelSelectionMenu config={modelConfig} submitting={modelSubmitting} overlay={overlay} onSelect={onSelectModel} />
          ) : !modelError ? (
            <div className={cn("px-3 py-3 text-sm", overlay ? "text-text" : "text-text-muted")}>没有可用模型</div>
          ) : null}
        </div>
      )}
    </>
  )
}
