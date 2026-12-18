import { FolderOpen, FolderPlus } from "lucide-react"
import { useState } from "react"
import { selectDesktopWorkspaceDirectory } from "../../lib/desktop-window"
import { ConfirmDialog } from "../feedback/ActionDialog"

export function ProjectCreateDialog({ onCreate, onClose }: {
  onCreate(name: string, path: string): Promise<void>
  onClose(): void
}) {
  const [path, setPath] = useState("")
  const [customName, setCustomName] = useState<string>()
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState("")
  const name = customName ?? path.trim().split(/[\\/]+/).filter(Boolean).at(-1)?.slice(0, 128) ?? ""

  const choose = async () => {
    if (choosing) return
    setChoosing(true)
    setError("")
    try {
      const selected = await selectDesktopWorkspaceDirectory(path.trim() || undefined)
      if (selected) setPath(selected)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "选择文件夹失败，请重试。")
    } finally { setChoosing(false) }
  }

  return <ConfirmDialog title="新建项目" icon={FolderPlus} action="创建" pendingLabel="创建中…"
    busy={choosing} disabled={!name.trim() || !path.trim()} onClose={onClose}
    onSubmit={() => { setError(""); return onCreate(name.trim(), path.trim()) }}>
    <label htmlFor="project-path">工作区文件夹</label>
    <div className="flex gap-2">
      <input data-initial-focus id="project-path" className="flex-1" value={path} required maxLength={4096}
        placeholder="输入文件夹绝对路径" onChange={event => { setPath(event.target.value); setError("") }} />
      {window.edenAgentDesktop && <button type="button" aria-label="选择文件夹" title="选择文件夹"
        className="border border-border px-3 text-text" onClick={() => void choose()}>
        <FolderOpen className="h-4 w-4" />
      </button>}
    </div>
    <label htmlFor="project-name" className="mt-4">项目名称</label>
    <input id="project-name" value={name} required maxLength={128}
      onChange={event => { setCustomName(event.target.value); setError("") }} />
    {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
  </ConfirmDialog>
}
