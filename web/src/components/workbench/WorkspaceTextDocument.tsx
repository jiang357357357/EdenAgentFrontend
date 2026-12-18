import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Columns2, FileCode2, FileDiff, FileSearch, RefreshCw, Save, Search } from "lucide-react"
import { filePreviewKind, WorkspaceFilePreview } from "./WorkspaceFilePreview"
import { formatOnOpen } from "./workspace-initial-format"
import { shouldFormatOnOpen, useWorkspaceFileActions } from "./use-workspace-file-actions"
import { readWorkspaceFile, saveWorkspaceFile, type WorkspaceFileContent } from "../../lib/agent-client"
import { useDocumentLifecycle, useDocumentRegistration } from "./document-lifecycle"
import { WorkspaceMonacoView } from "./WorkspaceMonacoView"
import { workspaceEditorLanguage } from "./workspace-editor-language"

const messageFor = (error: unknown) => error instanceof Error ? error.message : String(error)

export default function WorkspaceTextDocument({ sessionId, file, reload }: {
  sessionId: string
  file: WorkspaceFileContent
  reload(): void
}) {
  const binding = useDocumentLifecycle()
  const [base, setBase] = useState(file)
  const [draft, setDraft] = useState(file.content)
  const [disk, setDisk] = useState<WorkspaceFileContent>()
  const [position, setPosition] = useState({ line: 1, column: 1 })
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState("")
  const latestDraft = useRef(draft)
  const [language, languageName] = workspaceEditorLanguage(file.name)
  const [layout, setLayout] = useState<"normal" | "pending" | { text: string }>(() =>
    shouldFormatOnOpen(file.content, language) ? "pending" : "normal")
  const preparing = layout === "pending"
  const automatic = typeof layout === "object" && draft === layout.text
  const dirty = !automatic && draft !== base.content
  useEffect(() => {
    if (!preparing) return
    return formatOnOpen(file.content, language, file.name, value => {
      if (!value || value === file.content) { setLayout("normal"); return }
      latestDraft.current = value
      setDraft(value)
      setLayout({ text: value })
    })
  }, [file.content, file.name, language, preparing])
  const acceptLayout = useCallback(() => setLayout("normal"), [])
  const kind = filePreviewKind(file.name, language)
  const { editor, wrap, mode, setMode, editing, togglePreview, commands, shortcuts } = useWorkspaceFileActions({
    content: file.content, language, preview: !!kind, saving, preparing, onError: setError,
    acceptLayout: automatic ? acceptLayout : undefined,
  })
  const previewButton = useRef<HTMLButtonElement>(null)
  const previousMode = useRef(mode)
  useLayoutEffect(() => {
    if (previousMode.current === mode) return
    previousMode.current = mode
    if (mode === "preview") previewButton.current?.focus({ preventScroll: true })
    else if (editing) editor.current?.focus()
  }, [mode, editing, editor])

  async function compareDisk() {
    setReading(true)
    try {
      const current = await readWorkspaceFile(sessionId, file.path)
      if (current.binary || current.truncated || !current.sha256) throw new Error("磁盘版本无法作为文本比较。")
      setDisk(current)
      setMode("compare")
    } finally { setReading(false) }
  }

  async function save() {
    if (preparing || automatic) return
    if (!base.sha256) throw new Error("文件版本未确认，请重新读取。")
    const content = latestDraft.current
    if (content === base.content) return
    const encoded = (base.utf8Bom ? "\uFEFF" : "") + content
    if (new TextEncoder().encode(encoded).byteLength > 1024 * 1024) throw new Error("文件超过 1 MiB，无法在此保存。")
    setSaving(true)
    setError("")
    try {
      const result = await saveWorkspaceFile(sessionId, file.path, encoded, base.sha256)
      setBase({ ...base, content, sha256: result.revision })
      if (typeof layout === "object") setLayout("normal")
      if (latestDraft.current !== content) throw new Error("已保存提交的内容。提交后输入的文字仍待保存。")
      if (mode === "compare") setMode("edit")
    } catch (failure) {
      if (!messageFor(failure).includes("File changed since it was read")) throw failure
      const conflict = "磁盘文件已变化，当前修改已保留。"
      try { await compareDisk() }
      catch (error) { throw new Error(`${conflict}${messageFor(error)}`) }
      throw new Error(conflict)
    } finally { setSaving(false) }
  }

  useDocumentRegistration({ dirty, save, commands, saveLabel: "文件已保存" })
  const saveFromEditor = () => {
    if (!dirty || saving) return
    void (binding ? binding.store.save(binding.id) : save()).catch(error => setError(messageFor(error)))
  }
  const compare = () => {
    if (mode === "compare") { setMode("edit"); return }
    setError("")
    void compareDisk().catch(error => setError(messageFor(error)))
  }

  const previewLabel = mode === "preview" ? "显示源代码" : "打开预览"
  const sideLabel = mode === "side" ? "关闭侧边预览" : "在侧边打开预览"
  return <section onKeyDownCapture={shortcuts} className="workbench-file workbench-text-file" aria-label={`文件 ${file.name}`}>
    <header inert={preparing}>
      <span className="min-w-0 flex-1 truncate" title={file.path}>{file.path}</span>
      <div className="workbench-file-actions">
        <button type="button" onClick={reload} disabled={saving || reading || dirty} aria-label="重新读取文件" title="重新读取文件"><RefreshCw size={15} /></button>
        <button type="button" disabled={!editing} onClick={() => editor.current?.find()} aria-label="查找" title="查找（Ctrl+F）"><Search size={15} /></button>
        <button type="button" disabled={saving || reading} onClick={compare} aria-label="对比磁盘版本" aria-pressed={mode === "compare"} title="对比磁盘版本"><FileDiff size={15} /></button>
        {kind && <>
          <button type="button" ref={previewButton} disabled={mode === "compare"} aria-label={previewLabel}
            title={`${previewLabel}（Ctrl+Shift+V）`} onClick={() => togglePreview(false)}>
            {mode === "preview" ? <FileCode2 size={16} /> : <FileSearch size={16} />}
          </button>
          <button type="button" disabled={mode === "compare"} aria-label={sideLabel} aria-pressed={mode === "side"}
            title={`${sideLabel}（Ctrl+K V）`} onClick={() => togglePreview(true)}><Columns2 size={16} /></button>
        </>}
        <button type="button" disabled={!dirty || saving} onClick={saveFromEditor} aria-label="保存文件"
          title={dirty && typeof layout === "object" ? "保存文件（含自动排版，Ctrl+S）" : "保存文件（Ctrl+S）"}><Save size={15} /></button>
      </div>
    </header>
    {error && <p className="workbench-file-notice text-danger" role="alert">{error}</p>}
    {mode === "compare" && <div className="workbench-file-comparison-label">
      <span>磁盘版本</span>
      <div><span>当前内容</span>
        {disk && disk.sha256 !== base.sha256 && <button type="button" disabled={saving || reading}
          onClick={() => { setBase(disk); if (typeof layout === "object") setLayout("normal"); setMode("edit"); setError("") }}
          title="保留当前内容，下次保存会核对这个磁盘版本">以磁盘版本为保存基准</button>}
      </div>
    </div>}
    <div className="workbench-file-content" data-layout={mode}>
      {!preparing && <WorkspaceMonacoView filename={file.name} language={language} value={draft} editing={editing}
        initialSource={automatic ? file.content : undefined} comparisonDraft={automatic ? base.content : undefined}
        wrapLines={wrap} onPreview={kind ? togglePreview : undefined}
        comparison={mode === "compare" ? disk?.content : undefined} readOnly={saving} handle={editor}
        onChange={value => {
          latestDraft.current = value
          if (automatic && value === base.content) setLayout("normal")
          setDraft(value)
        }}
        onPosition={(line, column) => setPosition({ line, column })} onSave={saveFromEditor} />}
      {kind && (mode === "preview" || mode === "side") && <WorkspaceFilePreview kind={kind} draft={automatic ? base.content : draft} />}
    </div>
    <footer className="workbench-file-status">
      <span role="status">{preparing ? "正在排版…" : saving ? "正在保存…" : reading ? "正在读取磁盘…" :
        dirty ? "未保存" : automatic && editing ?
          <button type="button" title="点击显示原文。若直接编辑，保存时将包含当前排版。" aria-label="显示原文"
            onClick={() => { setLayout("normal"); editor.current?.restoreSource(base.content) }}>自动排版</button>
          : "已载入"}</span>
      <button type="button" disabled={!editing || preparing} onClick={() => editor.current?.goToLine()} title="跳到行（Ctrl+G）">行 {position.line}，列 {position.column}</button>
      <span className="file-encoding">{base.utf8Bom ? "UTF-8 BOM" : "UTF-8"}</span>
      <span>{draft.includes("\r\n") ? "CRLF" : "LF"}</span>
      <span>{languageName}</span>
    </footer>
  </section>
}
