import { useEffect, useLayoutEffect, useRef } from "react"
import { editor, KeyCode, KeyMod, Uri } from "monaco-editor"
import { trackWorkspaceTheme } from "./workspace-monaco"

let documentNumber = 0

export interface WorkspaceEditorHandle {
  focus(): void
  find(): void
  goToLine(): void
  format(): Promise<void>
  restoreSource(source: string): void
}

interface Props {
  filename: string
  language: string
  value: string
  editing: boolean
  comparison?: string
  comparisonDraft?: string
  initialSource?: string
  readOnly: boolean
  wrapLines: boolean
  onPreview?(side: boolean): void
  handle: React.RefObject<WorkspaceEditorHandle | null>
  onChange?(value: string): void
  onPosition?(line: number, column: number): void
  onSave?(): void
}

export function WorkspaceMonacoView(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const diffHost = useRef<HTMLDivElement>(null)
  const view = useRef<editor.IStandaloneCodeEditor | null>(null)
  const diffView = useRef<editor.IStandaloneDiffEditor | null>(null)
  const model = useRef<editor.ITextModel | null>(null)
  const latest = useRef(props)
  latest.current = props

  useLayoutEffect(() => {
    if (!host.current) return
    const stopTheme = trackWorkspaceTheme()
    const { initialSource, value } = latest.current
    const document = editor.createModel(initialSource ?? value, props.language,
      Uri.from({ scheme: "inmemory", authority: "eden-workspace", path: `/${++documentNumber}/${props.filename}` }))
    const widget = editor.create(host.current, {
      model: document,
      automaticLayout: true,
      ariaLabel: `${latest.current.readOnly ? '查看' : '编辑'} ${props.filename}`,
      fontSize: 14,
      fontFamily: "Cascadia Code, Consolas, monospace",
      padding: { top: 12, bottom: 12 },
      scrollBeyondLastLine: false,
      minimap: { enabled: false },
      wordWrap: latest.current.wrapLines ? 'on' : 'off',
      // Prefer breaks at tag boundaries in narrow panes, especially before closing tags.
      ...((props.language === "html" || props.language === "xml") && {
        wordWrapBreakBeforeCharacters: editor.EditorOptions.wordWrapBreakBeforeCharacters.defaultValue + "<",
        wordWrapBreakAfterCharacters: editor.EditorOptions.wordWrapBreakAfterCharacters.defaultValue.replace("/", "") + ">",
      }),
      readOnly: latest.current.readOnly,
      accessibilitySupport: "auto",
    })
    function replaceSource(text: string) {
      widget.pushUndoStop()
      widget.executeEdits("eden.layout", [{ range: document.getFullModelRange(), text }])
      widget.pushUndoStop()
      widget.setPosition({ lineNumber: 1, column: 1 })
      widget.setScrollPosition({ scrollLeft: 0, scrollTop: 0 })
    }
    if (initialSource !== undefined) {
      // One undoable operation. A one-line model otherwise defaults to the host OS line ending.
      document.setEOL(value.includes("\r\n") ? editor.EndOfLineSequence.CRLF : editor.EndOfLineSequence.LF)
      replaceSource(value)
    }
    model.current = document
    view.current = widget
    props.handle.current = {
      focus: () => widget.focus(),
      find: () => { widget.focus(); widget.trigger("eden-workspace", "actions.find", null) },
      goToLine: () => { widget.focus(); widget.trigger("eden-workspace", "editor.action.gotoLine", null) },
      restoreSource: source => { replaceSource(source); widget.focus() },
      format: async () => {
        widget.focus()
        const action = widget.getAction("editor.action.formatDocument")
        if (!action?.isSupported()) throw new Error("当前文件的格式化服务尚不可用。")
        await action.run()
      },
    }
    if (latest.current.onPreview) widget.addAction({
      id: "eden.previewToSide", label: "在侧边打开预览",
      keybindings: [KeyMod.chord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyV)],
      contextMenuGroupId: "navigation", contextMenuOrder: 1,
      run: () => latest.current.onPreview?.(true),
    })
    const changed = document.onDidChangeContent(() => latest.current.onChange?.(document.getValue()))
    const cursor = widget.onDidChangeCursorPosition(({ position }) => latest.current.onPosition?.(position.lineNumber, position.column))
    if (latest.current.onSave) widget.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => latest.current.onSave?.())
    return () => {
      diffView.current?.setModel(null)
      changed.dispose()
      cursor.dispose()
      widget.dispose()
      document.dispose()
      stopTheme()
      model.current = null
      view.current = null
      props.handle.current = null
    }
  }, [props.filename, props.language, props.handle])

  useLayoutEffect(() => { view.current?.updateOptions({ readOnly: props.readOnly }) }, [props.readOnly])
  useLayoutEffect(() => { if (props.editing) view.current?.layout() }, [props.editing])
  useLayoutEffect(() => {
    const wordWrap = props.wrapLines ? "on" : "off"
    view.current?.updateOptions({ wordWrap })
    diffView.current?.updateOptions({ diffWordWrap: wordWrap })
    const position = view.current?.getPosition()
    if (position && props.editing) view.current?.revealPositionInCenterIfOutsideViewport(position)
  }, [props.wrapLines])

  useEffect(() => {
    if (props.comparison === undefined || !diffHost.current || !model.current) return
    const original = editor.createModel(props.comparison, props.language)
    // Compare the unsaved document, not a display-only layout of that document.
    const unformatted = props.comparisonDraft === undefined ? undefined : editor.createModel(props.comparisonDraft, props.language)
    const diff = editor.createDiffEditor(diffHost.current, {
      automaticLayout: true, readOnly: true, originalEditable: false, renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: false, diffWordWrap: latest.current.wrapLines ? "on" : "off",
      fontSize: 14, scrollBeyondLastLine: false, minimap: { enabled: false },
    })
    diffView.current = diff
    diff.setModel({ original, modified: unformatted ?? model.current })
    return () => { diffView.current = null; diff.dispose(); original.dispose(); unformatted?.dispose() }
  }, [props.comparison, props.comparisonDraft, props.filename, props.language])

  return <>
    <div className="workbench-file-editor" ref={host} hidden={!props.editing} />
    {props.comparison !== undefined && <div className="workbench-file-editor" ref={diffHost} aria-label="磁盘与当前内容对比" />}
  </>
}
