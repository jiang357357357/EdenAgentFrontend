import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react"
import type { WorkbenchCommand } from "./WorkbenchDialogs"
import type { WorkspaceEditorHandle } from "./WorkspaceMonacoView"

type Mode = "edit" | "preview" | "side" | "compare"
const formatLanguages = new Set(["html", "javascript", "typescript", "css", "scss", "less", "json"])

// Only a complete document can be formatted. Keep ordinary source and paged files untouched.
export function shouldFormatOnOpen(text: string, language: string) {
  if (!formatLanguages.has(language) || text.length < 120) return false
  const source = text.trim()
  if (source.length < 120) return false
  if (!/[\r\n]/.test(source)) return true
  // A compact HTML report can have a separate doctype or a few line breaks.
  let compact = 0
  for (const [line] of source.matchAll(/[^\r\n]+/g)) {
    if (line.length >= 1000) compact += line.length
  }
  return compact > source.length / 2
}

/** Treat a compact report as one line even when it has a trailing newline. Never modify the model. */
export function initialFileWrap(text: string) {
  if (text.length < 1000) return false
  const line = text.trim()
  if (line.length >= 1000 && !/[\r\n]/.test(line)) return true
  if (text.length < 10000) return false
  let long = 0, short = 0
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    if (match[0].length >= 10000) long += match[0].length
    else short += match[0].length
  }
  return long > short
}

interface FileOptions {
  content: string
  language: string
  preview?: boolean
  readOnly?: boolean
  saving?: boolean
  preparing?: boolean
  acceptLayout?(): void
  onError?(message: string): void
}

export function useWorkspaceFileActions({ content, language, preview, readOnly, saving, preparing, acceptLayout, onError }: FileOptions) {
  const editor = useRef<WorkspaceEditorHandle | null>(null)
  const [mode, setMode] = useState<Mode>("edit")
  const [wrap, setWrap] = useState(() => !!readOnly || !!preparing || initialFileWrap(content))
  const editing = mode === "edit" || mode === "side"
  const toggleWrap = useCallback(() => {
    setWrap(current => !current)
    if (editing) editor.current?.focus()
  }, [editing])
  const togglePreview = useCallback((side: boolean) => {
    const target = side ? "side" : "preview"
    setMode(current => current === target ? "edit" : target)
  }, [])
  const format = useCallback(async () => {
    onError?.("")
    if (acceptLayout) {
      acceptLayout()
      editor.current?.focus()
      return
    }
    try { await editor.current?.format() }
    catch (error) { onError?.(error instanceof Error ? error.message : "格式化失败。") }
  }, [onError, acceptLayout])
  const commands = useMemo(() => {
    const result: WorkbenchCommand[] = []
    if (preparing) return result
    if (mode !== "preview") result.push({
      id: "editor.action.toggleWordWrap", title: "自动换行", shortcut: "Alt+Z", checked: wrap, run: toggleWrap,
    })
    if (editing && !saving && !readOnly && formatLanguages.has(language)) result.push({
      id: "editor.action.formatDocument", title: "格式化文档", shortcut: "Shift+Alt+F", run: format,
    })
    if (preview && mode !== "compare") result.push(
      { id: "file.preview", title: mode === "preview" ? "显示源代码" : "打开预览", shortcut: "Ctrl+Shift+V", run: () => togglePreview(false) },
      { id: "file.previewSide", title: mode === "side" ? "关闭侧边预览" : "在侧边打开预览", shortcut: "Ctrl+K V", run: () => togglePreview(true) },
    )
    return result
  }, [preparing, mode, editing, wrap, toggleWrap, format, saving, readOnly, language, preview, togglePreview])

  function shortcuts(event: KeyboardEvent<HTMLElement>) {
    if (preparing || event.defaultPrevented || event.nativeEvent.isComposing) return
    const modifier = event.ctrlKey || event.metaKey
    if (event.altKey && !modifier && !event.shiftKey && event.code === "KeyZ" && mode !== "preview") toggleWrap()
    else if (event.altKey && !modifier && event.shiftKey && event.code === "KeyF" && editing && acceptLayout) void format()
    else if (modifier && event.shiftKey && !event.altKey && event.code === "KeyV" && preview && mode !== "compare") togglePreview(false)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return { editor, mode, setMode, editing, wrap, togglePreview, commands, shortcuts }
}
