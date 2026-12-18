import { DangerButton } from "../feedback/DangerButton"
import { useId } from "react"
import type { SharedFile, SharedVersion } from "../../lib/shared-workspace-client"
import { sharedButtonClass, sharedInputClass } from "./shared-workspace-view"

export function SharedWorkspaceHistory({ files, versions, fileId, loading, busy, canWrite, onSelect, onRestore }: {
  files: SharedFile[]
  versions: SharedVersion[]
  fileId: string
  loading: boolean
  busy: boolean
  canWrite: boolean
  onSelect(fileId: string): void
  onRestore(fileId: string, revision: number): void | Promise<unknown>
}) {
  const id = useId()
  const file = files.find(item => item.fileId === fileId)
  return <section aria-label="历史版本" className="space-y-3">
    <label className="block space-y-1 text-sm" htmlFor={id}>
      <span>选择文件</span>
      <select id={id} className={sharedInputClass} value={fileId} disabled={busy}
        onChange={event => onSelect(event.target.value)}>
        <option value="">请选择要查看历史的文件</option>
        {files.map(file => <option key={file.fileId} value={file.fileId}>{file.path}{file.deleted ? "（已删除）" : ""}</option>)}
      </select>
    </label>
    {fileId ? <button type="button" className={sharedButtonClass} disabled={busy || loading} onClick={() => onSelect(fileId)}>刷新历史</button> : null}
    {files.length === 0 ? <p className="text-sm text-text-muted">同步后，可在这里选择文件查看版本。</p> : null}
    {loading ? <p role="status" className="text-sm text-text-muted">正在读取历史版本…</p> : versions.map(version =>
      <article key={version.revision} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
        <span>版本 {version.revision} · {version.deleted ? "删除记录" : `${version.size} 字节`}</span>
        <DangerButton key={fileId} className={sharedButtonClass} disabled={busy || !canWrite || !file}
          heading={version.deleted ? "恢复删除记录" : "恢复历史版本"} action="确认恢复"
          message={`确定将“${file?.path}”恢复到版本 ${version.revision} 吗？${version.deleted ? "这会删除当前文件。" : ""}恢复时会先备份当前本地文件，再生成新版本。`}
          onConfirm={() => onRestore(fileId, version.revision)}>恢复此版本</DangerButton>
      </article>)}
    {!canWrite ? <p className="text-xs text-text-muted">只读成员可以查看历史，恢复需要编辑权限。</p> : null}
  </section>
}
