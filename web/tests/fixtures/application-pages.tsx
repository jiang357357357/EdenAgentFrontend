import { useState, type CSSProperties } from 'react'
import { useApplicationPageNavigation } from '../../src/components/workbench/use-application-page-navigation'
import { Workbench } from '../../src/components/workbench/Workbench'
import { ActivityRail } from '../../src/components/layout'
import { useChatWorkbench } from '../../src/components/workbench/use-chat-workbench'
import { SelfAwakePage } from '../../src/pages/self-awake'
import { MemoPage } from '../../src/pages/memo'

function Draft() {
  const [value, setValue] = useState('')
  return <textarea aria-label="布局验收草稿" value={value} onChange={event=>setValue(event.target.value)} />
}
export function ApplicationPagesAcceptance() {
  const { page, navigate, contentRef, motion } = useApplicationPageNavigation<string>('chat')
  const sessionId = (window as any).__testBoot.sessionId
  const workbench = useChatWorkbench({ account:'application-pages-test',sessionId,sessions:[{id:sessionId,title:'布局验收会话'}],
    onSelectSession:()=>{},onNewSession:()=>{},onShowChat:()=>navigate('chat') })
  ;(window as any).__applicationWorkbench = workbench.state
  ;(window as any).__navigateApplicationPage = navigate
  return <div className="chat-workspace interface-background theme-page fixed inset-0 overflow-hidden"
    style={{'--interface-background-image':'linear-gradient(135deg, #264653, #9281ad)'} as CSSProperties}>
    <Workbench state={workbench.state} dispatch={workbench.dispatch}
      applicationPage={{id:page,contentRef,motion,onChange:navigate,render:id=>id==='selfAwake'
        ? <SelfAwakePage onBack={()=>navigate('chat')}/> : <MemoPage onBack={()=>navigate('chat')} roleSessionId={sessionId}/>}}
      sessionId={sessionId} running={false} onSelect={workbench.select}
      onNewChat={workbench.newChat} onOpenPlugin={workbench.openPlugin} onOpenPage={navigate}
      storageKey={workbench.storageKey} hydrated={workbench.ready} renderChat={()=> <Draft/>}
      activityRail={showEditors=><ActivityRail active={page==='chat'?'sessions':page}
        onOpenFiles={showEditors} onOpenSessions={showEditors} onOpenSelfAwake={()=>navigate('selfAwake')}
        onOpenMemo={()=>navigate('memo')} onOpenAllSessions={()=>{}} onOpenRoles={()=>{}}
        onOpenSkills={()=>{}} onOpenConnectors={()=>{}} onOpenSettings={()=>{}}/>}
      sidebar={null}/>
  </div>
}
