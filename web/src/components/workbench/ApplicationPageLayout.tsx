import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { applicationLayerState, applicationPageTitles, isApplicationPage, type ApplicationPageRoute, type ChatParticipantSelection } from './application-pages'

/** Keep editors mounted so navigating an application page never discards drafts or layout. */
export function ApplicationPageLayout({ page, sessionId, chat, editorVisible = false, editorPresent = editorVisible, pluginSurfaces, children, fillWindow }: {
  page?: ApplicationPageRoute; sessionId?: string; chat?: ChatParticipantSelection; editorVisible?: boolean; editorPresent?: boolean
  pluginSurfaces?: ReactNode; children?: ReactNode; fillWindow?: boolean
}) {
  const active = isApplicationPage(page?.id), content = useRef<HTMLDivElement>(null), workbench = useRef<HTMLDivElement>(null)
  const motion = page?.motion
  const chatLayer = applicationLayerState('chat', motion)
  const preserveChat = !active || motion?.from === 'chat' || motion?.to === 'chat'
  const pageIds = (motion ? [motion.from, motion.to] : [page?.id]).filter((id): id is string => isApplicationPage(id))
  const previous = useRef(editorVisible)
  useLayoutEffect(() => {
    const inActivityRail = document.activeElement?.closest(".workbench-activity-rail")
    if (active && !inActivityRail) content.current?.focus({ preventScroll: true })
    else if (!active && !inActivityRail && !previous.current && editorVisible) {
      const target = workbench.current?.querySelector<HTMLElement>('.workbench-surface:not([hidden]) .workbench-conversation-view textarea')
        ?? workbench.current?.closest('.workbench-shell')?.querySelector<HTMLElement>('.workbench-command')
      target?.focus({ preventScroll: true })
    }
    previous.current = editorVisible
  }, [active, editorVisible, page?.id])
  return <div ref={page?.contentRef} data-navigation-page={page?.id} data-navigation-reveal={motion ? '' : undefined}
    className={fillWindow ? 'workbench-content h-full w-full' : 'workbench-content'}>
    {!fillWindow && <div hidden={!preserveChat} inert={active} data-page-layer="chat" data-page-layer-state={chatLayer}
      className="workbench-chat-layer">
      <div ref={workbench} hidden={!editorPresent} inert={!editorVisible} data-application-workbench="" className="workbench-editor-area">{children}</div>
      {pluginSurfaces}
    </div>}
    {page && pageIds.map(id => {
      const isCurrent = id === page.id
      return <div key={id} ref={isCurrent ? content : undefined} tabIndex={-1} role="region" aria-label={applicationPageTitles[id]}
        inert={!isCurrent} data-application-page={isCurrent ? id : undefined} data-page-layer={id} data-page-layer-state={applicationLayerState(id, motion)}
        className="workbench-application-page outline-none">
        {page.render(id, sessionId, chat)}
      </div>
    })}
  </div>
}
