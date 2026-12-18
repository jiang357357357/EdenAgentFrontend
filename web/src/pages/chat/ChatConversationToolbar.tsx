import { Lock, LockOpen } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useWorkbenchToolbarSlot } from '../../components/workbench/workbench-toolbar-slot'
import { ReplyLengthControls } from '../../components/chat/ReplyLengthControls'
import { cn } from '../../lib/utils'
import type { ChatPageProps } from './chat-page-props'
type Props = Pick<ChatPageProps,'activeSession'|'assistant'|'onAutoScrollChange'|'autoScrollEnabled'|'autoScrollReady'> & { actorName: string }
export function ChatConversationToolbar({activeSession,assistant,actorName,onAutoScrollChange,autoScrollEnabled,autoScrollReady}: Props) {
  const target = useWorkbenchToolbarSlot()
  const Container = target ? 'div' : 'header'
  const controls = <Container role={target ? 'toolbar' : undefined} aria-label="会话工具栏" className={target ? 'workbench-chat-tools' : 'flex h-10 min-w-0 border-b border-border bg-bg/80'}>
          {!target && <h2 className="my-auto min-w-0 flex-1 truncate px-3 text-sm font-medium" title={activeSession?.title}>
            {activeSession?.title || '新会话'}
          </h2>}
          <div className="chat-conversation-actions ml-auto flex h-full shrink-0 items-center px-1.5">
            <ReplyLengthControls characters={activeSession?.participants?.length
              ? activeSession.participants.filter(item => item.characterID != null).map(item => ({ id: String(item.characterID), name: item.characterName || item.actorName || "角色" }))
              : assistant?.character?.id != null ? [{ id: String(assistant.character.id), name: actorName }] : []} />
            <button
              type="button"
              onClick={() => onAutoScrollChange(!autoScrollEnabled)}
              disabled={!autoScrollReady}
              aria-pressed={autoScrollEnabled}
              aria-label={autoScrollEnabled ? "关闭新消息自动滚动" : "开启新消息自动滚动"}
              title={
                autoScrollEnabled
                    ? "新消息自动滚动已开启，上翻暂停，回到底部继续"
                    : "新消息自动滚动已关闭"
              }
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-md transition-colors",
                autoScrollEnabled
                  ? "bg-card text-text shadow-sm"
                  : "text-text-muted hover:bg-bg hover:text-text",
              )}
            >
              {autoScrollEnabled ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
            </button>
          </div>
        </Container>
  return target ? createPortal(controls, target) : controls
}
