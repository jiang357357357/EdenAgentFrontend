import { editor } from "monaco-editor"
import EditorWorker from "monaco-editor/editor/editor.worker?worker"
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker"
import CssWorker from "monaco-editor/languages/features/css/css.worker?worker"
import HtmlWorker from "monaco-editor/languages/features/html/html.worker?worker"
import TypeScriptWorker from "monaco-editor/languages/features/typescript/ts.worker?worker"

const workers: Record<string, new () => Worker> = {
  json: JsonWorker, css: CssWorker, scss: CssWorker, less: CssWorker,
  html: HtmlWorker, handlebars: HtmlWorker, razor: HtmlWorker,
  javascript: TypeScriptWorker, typescript: TypeScriptWorker,
}

Object.assign(globalThis, {
  MonacoEnvironment: { getWorker: (_module: string, label: string) => new (workers[label] ?? EditorWorker)() },
})

function syncTheme() {
  const colors = getComputedStyle(document.documentElement)
  const base = colors.getPropertyValue("--interface-color-scheme").trim() === "light" ? "vs" : "vs-dark"
  editor.defineTheme("eden-workspace", {
    base, inherit: true, rules: [],
    colors: Object.fromEntries(Object.entries({
      "editor.background": "--color-card",
      "editor.foreground": "--color-text",
      "editorLineNumber.foreground": "--color-text-lighter",
      "editorLineNumber.activeForeground": "--color-text",
      "editorCursor.foreground": "--color-accent",
      "editorWidget.background": "--color-bg",
      "editorWidget.border": "--color-border",
      "editorGroup.border": "--color-border",
    }).flatMap(([key, token]) => {
      const value = colors.getPropertyValue(token).trim()
      return /^#[\da-f]{6}$/i.test(value) ? [[key, value]] : []
    })),
  })
  editor.setTheme("eden-workspace")
}

export function trackWorkspaceTheme() {
  syncTheme()
  const observer = new MutationObserver(syncTheme)
  observer.observe(document.documentElement, { attributeFilter: ["data-base-theme", "data-accent-theme", "class"] })
  return () => observer.disconnect()
}
