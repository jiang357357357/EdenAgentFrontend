import type { ReactNode, Ref } from 'react'

/** Application navigation is independent of movable chat/file/extension documents. */
export const applicationPageTitles: Record<string, string> = {
  allSessions: '所有会话', selfAwake: '自醒', memo: '备忘', 'shared-workspace': '共享资料库',
  skills: '技能', plugins: '插件管理', connectors: '连接器', configuration: '配置',
  settings: '设置', 'assistant-switcher': '值日生',
}
export function isApplicationPage(page?: string) {
  return page !== undefined && Object.hasOwn(applicationPageTitles, page)
}

export interface ChatParticipantSelection {
  documentId: string
  title: string
  participantIDs: Array<number | string>
  updateParticipants(assistantIDs: number[]): Promise<unknown>
}

export interface ApplicationPageRoute {
  id: string
  motion?: ApplicationPageMotion | null
  contentRef?: Ref<HTMLDivElement>
  render(page: string, sessionId?: string, chat?: ChatParticipantSelection): ReactNode
  onChange(page: string): void
}

export interface ApplicationPageMotion {
  from: string
  to: string
  phase: 'preparing' | 'revealing'
}

export function applicationLayerState(page: string, motion?: ApplicationPageMotion | null) {
  if (motion?.to === page) return motion.phase
  return motion?.from === page && motion.phase === 'revealing' ? 'outgoing' : 'active'
}
