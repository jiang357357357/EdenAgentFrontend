import { useState } from "react"
import { Trash2 } from "lucide-react"
import { ConfirmDialog } from "../../components/feedback/ActionDialog"
import { clearSelfAwakeHistory } from "../../lib/agent-client"
import { getErrorMessage } from "../../lib/auth"

export function SelfAwakeDiaryClearButton({ onCleared }: { onCleared: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState("")
  async function clear() {
    try {
      const result = await clearSelfAwakeHistory()
      setNotice(`已清空 ${result.deleted} 条自醒记录`)
      await onCleared()
    } catch (cause) {
      throw new Error(getErrorMessage(cause, "清空自醒历史失败，请重试。"))
    }
  }
  return <>
    <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-text-muted hover:text-danger" title="清空当前账号在此世界的全部自醒历史">
      <Trash2 className="h-4 w-4" />清空自醒历史
    </button>
    <span className="sr-only" role="status">{notice}</span>
    {open && <ConfirmDialog danger icon={Trash2} title="清空全部自醒历史？"
      message="将永久删除当前账号在此世界的全部日记和自醒执行记录，包括其他角色和未加载的记录。会话与当前唤醒计划保留，后续自醒会正常记录。"
      action="清空全部自醒历史" pendingLabel="正在清空…" onSubmit={clear} onClose={() => setOpen(false)} />}
  </>
}
