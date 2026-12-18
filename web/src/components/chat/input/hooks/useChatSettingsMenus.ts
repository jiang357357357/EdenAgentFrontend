import { ModelMenuController } from "../../../../lib/model-menu-controller"
import { usePreferenceRevision } from "../../../../lib/use-preference-revision"
import { subscribeModelBindings } from "../../../../lib/runtime-model-client"
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"

import {
  getModelMenuConfig,
  updateRuntimeModel,
  type RuntimeModelOption,
  type ModelSelectionTarget,
} from "../../../../lib/agent-client"
import type { PermissionMode } from "../../../../types"
import { permissionOptions } from "../ChatInputMenus"

interface ChatSettingsMenusOptions {
  hideComposerFooter: boolean
  isRunning?: boolean
  onPermissionModeChange?: (mode: PermissionMode) => Promise<void>
  permissionMode: PermissionMode
  sessionId?: string
}

export function useChatSettingsMenus({
  hideComposerFooter,
  isRunning = false,
  onPermissionModeChange,
  permissionMode,
  sessionId,
}: ChatSettingsMenusOptions) {
  const [permissionMenuOpen, setPermissionMenuOpen] = useState(false)
  const [permissionSubmitting, setPermissionSubmitting] = useState<PermissionMode | null>(null)
  const [permissionError, setPermissionError] = useState("")
  const [modelMenuOpen, setModelMenuOpen] = useState(false)
  const accountRevision = usePreferenceRevision()
  const modelController = useMemo(() => new ModelMenuController({ load: getModelMenuConfig, save: updateRuntimeModel }, sessionId), [sessionId, accountRevision])
  const { config, loading: modelLoading, submitting: modelSubmitting, error: modelError } =
    useSyncExternalStore(modelController.subscribe, modelController.snapshot, modelController.snapshot)
  const modelConfig = isRunning && config ? { ...config, readOnly: true } : config

  const closeMenus = () => {
    setPermissionMenuOpen(false)
    setModelMenuOpen(false)
  }

  const refreshModelConfig = () => {
    if (!modelLoading && (!isRunning || !config)) void modelController.refresh()
  }

  useLayoutEffect(() => {
    modelController.activate()
    const unsubscribe = subscribeModelBindings((id, next) => {
      if (sessionId === id) modelController.bindingChanged(next)
    })
    return () => { unsubscribe(); modelController.deactivate() }
  }, [modelController, sessionId])

  useEffect(() => {
    if (hideComposerFooter) return
    if (!sessionId) { void modelController.refresh(); return }
    // Allow the session activation effects to start their mandatory binding first.
    const timer = window.setTimeout(() => {
      const current = modelController.snapshot()
      if (!current.config && !current.loading) void modelController.refresh()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [hideComposerFooter, modelController, sessionId])

  useLayoutEffect(() => {
    setModelMenuOpen(false)
    const current = modelController.snapshot()
    if (!hideComposerFooter && !isRunning && current.config?.readOnly) void modelController.refresh()
  }, [hideComposerFooter, isRunning, modelController])

  const openPermissionMenu = () => {
    setPermissionMenuOpen(true)
    setModelMenuOpen(false)
  }

  const openModelMenu = () => {
    setModelMenuOpen(true)
    setPermissionMenuOpen(false)
    refreshModelConfig()
  }

  const togglePermissionMenu = () => {
    setPermissionMenuOpen((open) => !open)
    setModelMenuOpen(false)
  }

  const toggleModelMenu = () => {
    const next = !modelMenuOpen
    setModelMenuOpen(next)
    setPermissionMenuOpen(false)
    if (next) refreshModelConfig()
  }

  const selectPermissionMode = async (mode: PermissionMode) => {
    if (!onPermissionModeChange || mode === permissionMode) {
      setPermissionMenuOpen(false)
      return
    }
    setPermissionSubmitting(mode)
    setPermissionError("")
    try {
      await onPermissionModeChange(mode)
      setPermissionMenuOpen(false)
    } catch (error) {
      setPermissionError(error instanceof Error ? error.message : "权限模式切换失败，请稍后重试。")
    } finally {
      setPermissionSubmitting(null)
    }
  }

  const selectModel = async (option: RuntimeModelOption, target?: ModelSelectionTarget) => {
    if (!isRunning && await modelController.select(option, target)) setModelMenuOpen(false)
  }

  const activePermission = permissionOptions.find((option) => option.mode === permissionMode) ?? permissionOptions[0]
  const currentModel = modelConfig?.current ?? modelConfig?.options.find((option) => option.selected) ?? null
  const currentModelLabel = (modelConfig?.actors?.length ?? 0) > 1 ? "角色模型" : currentModel?.label || (modelLoading ? "..." : modelConfig ? "未配置模型" : "模型")
  const modelButtonTitle = modelError
    ? `模型配置读取失败: ${modelError}`
    : currentModel
      ? `模型: ${currentModel.label} (${currentModel.providerName || currentModel.provider}/${currentModel.modelID})`
      : "模型"

  return {
    activePermission,
    closeMenus,
    currentModel,
    currentModelLabel,
    modelButtonTitle,
    modelConfig,
    modelError,
    modelLoading,
    modelMenuOpen,
    modelSubmitting,
    openModelMenu,
    openPermissionMenu,
    permissionError,
    permissionMenuOpen,
    permissionSubmitting,
    selectModel,
    selectPermissionMode,
    toggleModelMenu,
    togglePermissionMenu,
  }
}
