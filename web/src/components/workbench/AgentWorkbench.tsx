import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Workbench } from './Workbench'
import { useChatWorkbench } from './use-chat-workbench'
import { SessionChatEditor } from './SessionChatEditor'
import { ActivityRail, Sidebar } from '../layout'
import { CharacterPanel } from '../character'
import { BackgroundControls } from '../chat/BackgroundControls'
import { PermissionRequestCard } from '../requests'
import { defaultAppearance } from '../../lib/use-appearance-preference'
import { getStoredRuntimeOrigin } from '../../lib/runtime-origin'
import type { ChatPageProps } from '../../pages/chat/chat-page-props'
import { ChatConversation } from '../../pages/chat/ChatConversation'
import type { ChatParticipantSelection } from './application-pages'
export function AgentWorkbench(props: ChatPageProps) {
  const {sessions,activeSessionId,currentUser,assistant,assistantError,activeCharacterAction,isThinking,backgroundPreference,backgroundImageUrl,appearancePreference,onSelectSession,onNewSession,applicationPage,onOpenPlugins,onDeleteSession,onRenameSession,onArchiveSession,onPinSession,onOpenAssistantSwitcher,onOpenSelfAwake,onOpenAllSessions,onOpenMemo,onOpenSkills,onOpenConnectors,onOpenConfiguration,onLogout,onOpenSettings,onOpenSharedWorkspace,sidebarActivity,onSidebarActivityChange,activePendingPermissions,onPermissionReply}=props
  const [characterEditing,setCharacterEditing]=useState(false)
  const [sidebarPanelOpen, setSidebarPanelOpen] = useState(false)
  const closeSidebarPanel = useCallback(() => setSidebarPanelOpen(false), [])
  const workbench=useChatWorkbench({account:String(currentUser?.id??'local'),sessionId:activeSessionId,sessions,onSelectSession,onNewSession,onShowChat:()=>applicationPage?.onChange('chat')})
  const [chatSelections, setChatSelections] = useState<Record<string, ChatParticipantSelection>>({})
  const registerChatSelection = useCallback((selection: ChatParticipantSelection) => {
    const id = selection.documentId
    setChatSelections(current => ({ ...current, [id]: selection }))
    return () => setChatSelections(current => {
      if (current[id] !== selection) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])
  const { active, focused } = workbench.state
  const page = applicationPage?.id ?? 'chat'
  const activeActivity = page === 'chat' ? (active.application ? undefined : sidebarActivity)
    : page === 'shared-workspace' ? 'files' : page
  const focusedDocumentId = active.application ?? active[focused]
  const chatSelection = focusedDocumentId ? chatSelections[focusedDocumentId] : undefined
  useEffect(()=>{
    if(!workbench.state.tabs.some(tab=>tab.kind==='page'&&tab.page==='character'))setCharacterEditing(false)
  },[workbench.state.tabs])
  useEffect(()=>{
    if(!characterEditing)return
    const finish=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog[open],:popover-open'))setCharacterEditing(false)
    }
    window.addEventListener('keydown',finish)
    return()=>window.removeEventListener('keydown',finish)
  },[characterEditing])
  return (<div
      className="chat-workspace theme-page fixed inset-0 z-10 flex h-[100vh] w-[100vw] overflow-hidden bg-bg interface-background interface-dark font-sans text-text"
      style={
        {
          "--interface-background-opacity": backgroundPreference.opacity / 100,
          "--interface-panel-background": `color-mix(in oklab, var(--color-bg) ${appearancePreference.panelOpacity ?? defaultAppearance.panelOpacity}%, transparent)`,
          "--interface-background-blur": `${backgroundPreference.blur}px`,
          "--interface-component-font-scale": appearancePreference.componentFontScale / 100,
          "--interface-component-font-delta": `${(appearancePreference.componentFontScale - 100) / 10}px`,
          "--interface-chat-font-delta": `${(appearancePreference.chatFontScale - 100) / 10}px`,
          ...(backgroundImageUrl ? { "--interface-background-image": `url(${backgroundImageUrl})` } : {}),
        } as React.CSSProperties
      }
    >
      <Workbench state={workbench.state} dispatch={workbench.dispatch} sessionId={activeSessionId} running={isThinking}
        applicationPage={applicationPage} chatSelection={chatSelection}
        appearanceControl={<BackgroundControls
          value={backgroundPreference}
          ready={props.backgroundReady}
          uploading={props.backgroundUploading}
          saving={props.backgroundSaving || props.appearanceSaving}
          settingError={props.appearanceSettingError}
          appearance={appearancePreference}
          appearanceReady={props.appearanceReady}
          onChange={props.onBackgroundChange}
          onAppearanceChange={props.onAppearanceChange}
          onSelectImage={props.onBackgroundImageSelect}
        />}
        characterMenu={{origin:getStoredRuntimeOrigin()??'local',name:assistant?.name||assistant?.character?.name,
          onConfigure:props.onOpenCharacterConfiguration??onOpenConfiguration,
          onOpenRoster:onOpenAssistantSwitcher,
          editing:characterEditing,onToggleEditing:()=>{setCharacterEditing(!characterEditing);if(!characterEditing)workbench.openPortrait()},
          onShowPortrait:()=>{setCharacterEditing(false);workbench.openPortrait()}}}
        onSelect={workbench.select} onNewChat={workbench.newChat} onOpenPlugin={workbench.openPlugin} onManagePlugins={onOpenPlugins}
        onOpenPage={page=>applicationPage?.onChange(page)} error={workbench.error} onRetry={workbench.retry} hydrated={workbench.ready} storageKey={workbench.storageKey}
        renderChat={(tab, focused) => <SessionChatEditor key={tab.id} tab={tab} focused={focused} base={props}
          onSessionCreated={workbench.bindSession} registerChatSelection={registerChatSelection}
          onOpenSessionAssistantSwitcher={() => { workbench.select(tab.id); props.onOpenSessionAssistantSwitcher() }} />}
        portrait={<CharacterPanel showEmpty editing={characterEditing} assistant={assistant} assistantError={assistantError} activeAction={activeCharacterAction}
          onConfigure={()=>{if(getStoredRuntimeOrigin()==='local'&&props.onOpenCharacterConfiguration)props.onOpenCharacterConfiguration('visual');else onOpenAssistantSwitcher()}} />}
        activityRail={(showEditors, sidebarCollapsed) => {
          const openSidebar = (activity: 'sessions' | 'files') => {
            onSidebarActivityChange(activity)
            setSidebarPanelOpen(sidebarCollapsed)
            showEditors()
          }
          return <ActivityRail
            active={activeActivity}
            onOpenFiles={() => openSidebar('files')}
            onOpenSessions={() => openSidebar('sessions')}
            onOpenAllSessions={onOpenAllSessions}
            onOpenRoles={onOpenAssistantSwitcher}
            onOpenSelfAwake={onOpenSelfAwake}
            onOpenMemo={onOpenMemo}
            onOpenSkills={onOpenSkills}
            onOpenConnectors={onOpenConnectors}
            onOpenConfiguration={onOpenConfiguration}
            onOpenSettings={onOpenSettings}
            onLogout={onLogout}
            logoutLabel={getStoredRuntimeOrigin() === "local" ? "返回世界选择" : "退出登录"}
          />
        }}
        sidebar={<Sidebar
        sessions={sessions}
        activeId={activeSessionId}
        onSelect={workbench.openSession}
        onDelete={onDeleteSession}
        onRename={onRenameSession}
        onArchive={onArchiveSession}
        onPin={onPinSession}
        onNewSession={workbench.newChat}
        onOpenFile={workbench.openFile}
        onWorkspaceChanged={workbench.resetFiles}
        onOpenSharedWorkspace={onOpenSharedWorkspace}
        activity={sidebarActivity}
        panelOpen={sidebarPanelOpen}
        onClosePanel={closeSidebarPanel}
      />}
      >
        {typeof document==='undefined'&&<ChatConversation {...props}/>}
      </Workbench>
      {activePendingPermissions.length > 0 && typeof document !== "undefined"
        ? createPortal(
            <section aria-label="待处理权限请求" className="fixed left-3 top-14 z-[9999] grid max-h-[45vh] w-[calc(100%-1.5rem)] max-w-md gap-3 overflow-y-auto">
              {activePendingPermissions.map((request) => (
                <PermissionRequestCard
                  key={request.id}
                  request={request}
                  onReply={onPermissionReply}
                  tone="overlay"
                />
              ))}
            </section>,
            document.body,
          )
        : null}

    </div>)
}
