import { Check, Copy, Trash2 } from "lucide-react"
import { NoticeCard } from "../../feedback"
import { ConfirmDialog } from "../../feedback/ActionDialog"
import { ReplyDuration } from "./ReplyDuration"
import { useMessageFooterActions } from "./use-message-footer-actions"

const iconButton = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"

export function MessageDeleteConfirmation({ disabled, messageCount, onCancel, onConfirm }: {
  disabled?: boolean; messageCount?: number; onCancel: () => void; onConfirm: () => Promise<void>
}) {
  return <ConfirmDialog danger icon={Trash2} title="确定删除这条回答吗？" action="删除" pendingLabel="删除中…"
    message={`将删除这一组回答的全部内容，包括思考、工具过程和表情图片，并从聊天记录和模型上下文中移除。${messageCount && messageCount > 1 ? `当前已显示 ${messageCount} 条消息。` : ""}用户输入保留，已执行的操作不会撤销。`}
    disabled={disabled} onSubmit={onConfirm} onClose={onCancel} />
}

export function MessageFooter({ durationMs, text, onDelete, onReadText, copyAvailable, messageCount, deleteDisabled = false }: {
  durationMs?: number; text: string; onDelete?: () => Promise<void>; onReadText?: () => Promise<string>
  copyAvailable?: boolean; messageCount?: number; deleteDisabled?: boolean
}) {
  const action = useMessageFooterActions(text, onReadText)
  const CopyIcon = action.copied ? Check : Copy
  return <div className="mx-[2.05vh] mt-[0.4vh] grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center gap-[0.8vh]">
      <ReplyDuration durationMs={durationMs} className="mr-[0.6vh]" />
      <button type="button" className={iconButton} disabled={action.copying || !(copyAvailable ?? Boolean(text.trim()))}
        aria-label={action.copied ? "已复制" : "复制回答"} title={action.copied ? "已复制" : "复制回答"}
        onClick={() => void action.copy()}><CopyIcon aria-hidden="true" className="h-4 w-4" /></button>
      <button type="button" className={iconButton} disabled={!onDelete || deleteDisabled}
        aria-label="删除回答" title={deleteDisabled ? "请等待当前回答结束后再删除" : "删除回答"}
        onClick={action.requestDelete}><Trash2 aria-hidden="true" className="h-4 w-4" /></button>
      <span role="status" className="sr-only">{action.copied ? "回答已复制" : ""}</span>
    </div>
    {action.copyError ? <NoticeCard tone="error" title="复制失败" description={action.copyError} /> : null}
    {action.confirming && onDelete && <MessageDeleteConfirmation disabled={deleteDisabled} messageCount={messageCount}
      onCancel={action.cancelDelete} onConfirm={onDelete} />}
  </div>
}
