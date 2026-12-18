import { InputDialog } from "../feedback/ActionDialog"

interface SessionTitleDialogProps {
  session: { id: string; title: string }
  onSave: (id: string, title: string) => Promise<void> | void
  onClose: () => void
}

export function SessionTitleDialog({ session, onSave, onClose }: SessionTitleDialogProps) {
  return <InputDialog title="编辑会话标题" label="标题" inputId="session-title-input"
    initialValue={session.title} maxLength={500} action="保存" pendingLabel="保存中…" onClose={onClose}
    onSubmit={title => { if (title !== session.title) return onSave(session.id, title) }} />
}
