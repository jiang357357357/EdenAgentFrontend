import { FileTabMenu, type TabMenuTarget } from './FileTabMenu'
import { ContextMenu } from '../feedback/ContextMenu'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PanelBottom, PanelLeft, PanelRight, Search, Wrench } from 'lucide-react'
import { PluginUiView } from '../plugin-ui/PluginUiSlot'
import { usePluginUi, PluginUiSession } from '../plugin-ui/PluginUiProvider'
import { WorkbenchSurface } from './WorkbenchSurface'
import { WorkbenchSeparator } from './WorkbenchSeparator'
import { WorkbenchDiagnostics } from './WorkbenchDiagnostics'
import { WorkbenchPluginMenu, type PluginMenuMode } from './WorkbenchPluginMenu'
import { WorkbenchCharacterMenu, type WorkbenchCharacterActions } from './WorkbenchCharacterMenu'
import { WorkbenchQueueControl } from './WorkbenchQueueControl'
import { WorkbenchGroup } from './WorkbenchGroup'
import { WorkspaceFileView } from './WorkspaceFileView'
import { lazy, Suspense } from 'react'
import type { SharedWorkspaceScope } from '../shared-workspace/use-shared-workspace'
import { ChatFileProvider } from './ChatFileProvider'
import { EditorGrid } from './EditorGrid'
import { editorGroups } from './editor-layout'
import { workbenchGeometry } from './workbench-geometry'
import { DocumentLifecycle, DocumentScope, useLifecycleRevision } from './document-lifecycle'
import { CommandPalette, CloseDocumentDialog } from './WorkbenchDialogs'
import { buildWorkbenchCommands } from './workbench-commands'
import { displayEditorLayout, sideEditorGroup, startTitle, type ConversationDraft, type ConversationView, type WorkbenchAction, type WorkbenchState, type WorkbenchTab } from './workbench-state'
import type { WorkspaceEntry } from '../../lib/agent-client'
import { WorkbenchStartPage } from './WorkbenchStartPage'
import { WorkbenchWorkspacePlaceholder, type WorkspaceActions } from './WorkbenchWorkspaceTree'
import type { PluginUiLoadedView } from '../../lib/plugin-ui-runtime'
import { useExtensionWorkbench } from './use-extension-workbench'
import { ExtensionWorkbenchContext, ExtensionContributionContext, ExtensionActivityContext } from '../plugin-ui/ExtensionWorkbenchContext'
import { WorkbenchExtensionActions } from './WorkbenchExtensionActions'
import { ExtensionIcon } from '../plugin-ui/ExtensionIcon'
import { ExtensionSettings } from '../plugin-ui/ExtensionSettings'
import { ExtensionDiagnostics } from '../plugin-ui/ExtensionDiagnostics'
import { createPortal } from 'react-dom'
import { FullPagePluginSurface, FloatingPluginSurface } from './PluginSurfaceHost'
import { WorkbenchPhoneSlot, type WorkbenchPhone } from './workbench-phone'
import { WorkbenchPhoneControl } from './WorkbenchPhoneControl'
import { MainWindowControls, usesCustomMainTitlebar } from '../layout/MainWindowControls'
import { ApplicationPageLayout } from './ApplicationPageLayout'
import { isApplicationPage, type ApplicationPageRoute, type ChatParticipantSelection } from './application-pages'
import { BrowserLinkContext, useWorkbenchBrowser } from './workbench-browser'
import { WorkbenchBrowserView } from './WorkbenchBrowserView'
import type { WorkbenchTabDrag } from './workbench-tab-drag'
import { WorkbenchApplicationMenu } from './WorkbenchApplicationMenu'
import { useWorkbenchZoom } from './use-workbench-zoom'
import { useWorkbenchSelection } from './use-workbench-selection'
import { useWorkbenchClose } from './use-workbench-close'

const SharedFilePreview = lazy(() => import('../shared-workspace/SharedFilePreview'))

export function Workbench({state,dispatch,sidebar,activityRail,children,sessionId,running,onSelect,onNewChat,portrait,onManagePlugins,onOpenPlugin,onOpenFile,workspaceActions,onOpenSharedWorkspace,
  error,onRetry,hydrated=true,storageKey='standalone-workbench',documentStore,renderConversation,onRestoreDraft,characterMenu,appearanceControl,onOpenPage,applicationPage,chatSelection}: {
  state:WorkbenchState;dispatch(action:WorkbenchAction):void;sidebar:ReactNode;children?:ReactNode;sessionId:string;running:boolean
  activityRail?:(showEditors:()=>void,revealSidebar:()=>boolean)=>ReactNode
  onSelect(id:string):void;onNewChat():void;portrait?:ReactNode;onManagePlugins?:()=>void;onOpenPlugin(view:PluginUiLoadedView,sessionId?:string):void
  onOpenFile?:(entry:WorkspaceEntry,group?:string,sessionId?:string)=>void
  workspaceActions?:WorkspaceActions
  onOpenSharedWorkspace?:(scope:SharedWorkspaceScope)=>void
  error?:string;onRetry?:()=>void;hydrated?:boolean;storageKey?:string;documentStore?:DocumentLifecycle
  renderConversation?:(conversation:ConversationDraft,focused:boolean)=>ReactNode
  onRestoreDraft?:(view:ConversationView)=>void
  characterMenu?:WorkbenchCharacterActions
  appearanceControl?:ReactNode
  onOpenPage?:(page:string)=>void;applicationPage?:ApplicationPageRoute;chatSelection?:ChatParticipantSelection
}) {
  const {views,catalogReady}=usePluginUi()
  const shell=useWorkbenchSelection()
  const [width,setWidth]=useState(()=>typeof window==='undefined'?1280:window.innerWidth||1280)
  const [height,setHeight]=useState(()=>typeof window==='undefined'?800:window.innerHeight||800)
  const [targets,setTargets]=useState<Record<string,HTMLDivElement|null>>({})
  const [toolbarTargets,setToolbarTargets]=useState<Record<string,HTMLDivElement|null>>({})
  const [draggedTabId,setDraggedTabId]=useState<string>()
  const [palette,setPalette]=useState(false),[notice,setNotice]=useState('')
  const [fileMenu,setFileMenu]=useState(false)
  const [fileReveal,setFileReveal]=useState<{sessionId:string;path:string}>()
  const zoom=useWorkbenchZoom(setNotice)
  const [pluginMenu,setPluginMenu]=useState<PluginMenuMode>(null)
  const [showRun,setShowRun]=useState(true)
  const [extensionSettings,setExtensionSettings]=useState(false),[contextMenu,setContextMenu]=useState<{path:string;x:number;y:number} | TabMenuTarget>()
  const [extensionDiagnostics,setExtensionDiagnostics]=useState(false)
  const [phone,setPhone]=useState<WorkbenchPhone>()
  const registerPhone=useCallback((control:WorkbenchPhone)=>{
    setPhone(control)
    return ()=>setPhone(current=>current===control?undefined:current)
  },[])
  const store=useMemo(()=>documentStore??new DocumentLifecycle(storageKey),[documentStore,storageKey]); useLifecycleRevision(store)
  useEffect(()=>{
    if(!hydrated||!catalogReady)return
    for(const tab of state.tabs)if(tab.kind==='plugin') {
      const view=views.find(view=>view.key===tab.viewKey)
      if(view&&tab.slot!==view.view.slot)dispatch({type:'replace',id:tab.id,document:{...tab,slot:view.view.slot}})
      else if(!view&&(tab.group==='application'||tab.group==='floating')){store.releaseDocument(tab.id);dispatch({type:'close',id:tab.id})}
    }
  },[views,catalogReady,hydrated,dispatch])
  const displayLayout=useMemo(()=>displayEditorLayout(state),[state.layout,state.sideEditor])
  const mainGroups=editorGroups(state.layout),groups=editorGroups(displayLayout),primary=mainGroups[0]
  const lastEditorGroup=useRef(primary)
  useLayoutEffect(()=>{
    if(editorGroups(displayLayout).includes(state.focused))lastEditorGroup.current=state.focused
  },[displayLayout,state.focused])
  const previousEditorGroup=groups.includes(lastEditorGroup.current)?lastEditorGroup.current:primary
  const portraitTab=state.tabs.find(tab=>tab.kind==='page'&&tab.page==='character')
  const auxiliaryTool=state.tabs.find(tab=>tab.group==='auxiliary'&&tab!==portraitTab)
  const hasSideTools=Boolean(auxiliaryTool)||views.some(({view})=>view.slot==='sidebar_panel')
  const hasAuxiliaryTabs=portraitTab?.group==='auxiliary'||Boolean(auxiliaryTool)
  const portraitSelected=portraitTab?.group==='auxiliary'&&state.active.auxiliary===portraitTab.id
  const auxiliaryTitle=portraitSelected?'角色栏':'侧边工具'
  const auxiliaryCommandTitle=auxiliaryTool?'显示／隐藏侧边工具':!hasSideTools&&characterMenu?'显示／隐藏角色栏':'打开侧边扩展'
  const layoutTabs=state.tabs.filter(tab=>tab.group!=='application'&&tab.group!=='floating')
  const compactTabs=layoutTabs.filter(tab=>groups.includes(tab.group))
  const {sidebarWidth,sidebarMax,sideWidth,sideMax,sideOverlay,auxiliaryVisible:auxiliary,compact,panelSide}=workbenchGeometry(state,width,height,state.sideOpen&&hasAuxiliaryTabs)
  const fullPage=state.tabs.find(tab=>tab.group==='application'&&tab.id===state.active.application)
  const applicationActive=isApplicationPage(applicationPage?.id)
  const editorVisible=!applicationActive&&!fullPage
  const chatPresent=!applicationActive||applicationPage?.motion?.from==='chat'||applicationPage?.motion?.to==='chat'
  const editorPresent=chatPresent&&!fullPage
  const focused=fullPage??state.tabs.find(tab=>tab.id===state.active[state.focused])
  const extensionSessionId=focused?.sessionId??sessionId
  const extensions=useExtensionWorkbench({sessionId:extensionSessionId,running,activeView:focused?.kind==='plugin'?focused.viewKey:undefined,onOpenView:onOpenPlugin,notice:setNotice,active:!applicationActive})
  const sideEditorFocused=state.focused===sideEditorGroup&&Boolean(state.sideEditor?.open)
  const single=sideEditorFocused?state.active[sideEditorGroup]??undefined:
    [state.active[state.focused],state.active[previousEditorGroup],state.active[primary]]
      .find(id=>compactTabs.some(tab=>tab.id===id))??compactTabs[0]?.id
  const editorTabVisible=(tab:WorkbenchTab)=>groups.includes(tab.group)&&(compact?single===tab.id:state.active[tab.group]===tab.id)
  const visible=(tab:WorkbenchTab)=>{
    if(tab.group==='auxiliary')return auxiliary&&state.active.auxiliary===tab.id
    if(tab.group==='panel')return state.bottomOpen&&!showRun&&state.active.panel===tab.id
    return editorTabVisible(tab)
  }
  const portraitVisible=Boolean(editorVisible&&portraitTab&&visible(portraitTab))
  const activeConversation=editorVisible?compactTabs.find(tab=>tab.kind==='chat'&&tab.id===state.conversation?.id&&editorTabVisible(tab)):undefined
  // Opening settings hides the editor. Keep only the existing call in the title bar.
  const settingsCall=applicationPage?.id==='settings'&&phone?.compact&&phone.documentId===state.conversation?.id?phone:undefined
  const expandAfterNavigation=useRef<string|null>(null)
  const phoneControl=settingsCall?{...settingsCall,open:()=>{
    expandAfterNavigation.current=settingsCall.documentId
    applicationPage?.onChange('chat')
  }}
    :phone?.documentId===activeConversation?.id?phone:undefined
  useLayoutEffect(()=>{
    const id=expandAfterNavigation.current
    if(!id||applicationPage?.motion?.phase==='preparing')return
    expandAfterNavigation.current=null
    if(editorVisible&&phoneControl?.documentId===id&&phoneControl.compact)phoneControl.open()
  },[applicationPage?.motion?.phase,editorVisible,phoneControl])
  const bind=useCallback((id:string,element:HTMLDivElement|null)=>setTargets(current=>current[id]===element?current:{...current,[id]:element}),[])
  const bindToolbar=useCallback((id:string,element:HTMLDivElement|null)=>setToolbarTargets(current=>current[id]===element?current:{...current,[id]:element}),[])
  const focus=useCallback((group:string)=>dispatch({type:'focus',group}),[dispatch])
  const showEditors=()=>{
    if(fullPage)dispatch({type:'dismissApplication'})
    if(applicationActive||applicationPage?.motion?.phase==='preparing')applicationPage?.onChange('chat')
  }
  const showEditorArea=(group?:string)=>{
    showEditors()
    if(group)focus(group)
  }
  const revealSidebar=()=>{
    if(sidebarMax<220)return false
    if(!state.sidebarOpen)dispatch({type:'layout',patch:{sidebarOpen:true}})
    return true
  }
  const sideEditorTitle=state.sideEditor?.open?'收起侧边面板':'打开侧边面板'
  const toggleSideEditor=()=>{showEditors();dispatch({type:'toggleSideEditor'})}
  const browser=useWorkbenchBrowser({ready:hydrated,storageKey,sessionId,active:editorVisible,dispatch,
    showEditors,onCommands:()=>setPalette(true),onZoom:zoom.adjust,notice:setNotice})
  const fourColumns=async()=>{
    showEditors()
    dispatch({type:'fourColumns'})
    if(!state.tabs.some(tab=>tab.kind==='browser'))await browser.open()
  }
  const {close,closeGroup,confirmation,cancel:cancelClose,finish:finishClose}=useWorkbenchClose({
    tabs:state.tabs,store,dispatch,closeBrowser:browser.close,notice:setNotice,
  })
  const togglePortrait=()=>{
    if(!characterMenu)return
    showEditors()
    if(portraitVisible&&portraitTab)close(portraitTab.id)
    else {
      characterMenu.onShowPortrait()
      if(portraitTab?.group==='panel')setShowRun(false)
    }
  }
  const toggleAuxiliary=()=>{
    if(!hasSideTools&&characterMenu)return togglePortrait()
    if(!auxiliaryTool){
      setPluginMenu(current=>current==='sidebar'?null:'sidebar')
      return
    }
    if(portraitSelected||!editorVisible||!auxiliary){
      onSelect(portraitSelected?auxiliaryTool.id:state.active.auxiliary??auxiliaryTool.id)
      return
    }
    dispatch({type:'layout',patch:{sideOpen:false}})
    if(state.focused==='auxiliary')focus(previousEditorGroup)
  }
  const move=(id:string,group:string,before?:string)=>dispatch({type:'move',id,group,before})
  const draggedTab=state.tabs.find(tab=>tab.id===draggedTabId)
  const tabDrag:WorkbenchTabDrag={
    tab:draggedTab,start:setDraggedTabId,end:()=>setDraggedTabId(undefined),
    move(group,before) {
      if(draggedTab)dispatch({type:'move',id:draggedTab.id,group,before,collapseEmpty:true})
      setDraggedTabId(undefined)
    },
    place(group,zone) {
      setDraggedTabId(undefined)
      if(!draggedTab)return
      if(zone==='center'){
        if(draggedTab.group===group)onSelect(draggedTab.id)
        else dispatch({type:'move',id:draggedTab.id,group,collapseEmpty:true})
        return
      }
      dispatch({type:'split',group,id:draggedTab.id,axis:zone==='top'||zone==='bottom'?'vertical':'horizontal',
        before:zone==='left'||zone==='top',collapseEmpty:true})
    },
  }
  useEffect(()=>{
    if(!draggedTabId)return
    const finish=()=>setDraggedTabId(undefined)
    window.addEventListener('dragend',finish,true)
    window.addEventListener('drop',finish)
    return ()=>{
      window.removeEventListener('dragend',finish,true)
      window.removeEventListener('drop',finish)
    }
  },[draggedTabId])
  const commands=[...zoom.commands,...(browser.available?[{id:'browser.open',title:'打开网页',run:()=>browser.open()}]:[]),
    ...(browser.available&&portrait?[{id:'layout.columns',title:'四列并排',run:fourColumns}]:[]),
    {id:'sideEditor.toggle',title:sideEditorTitle,run:toggleSideEditor},
    ...buildWorkbenchCommands({state,dispatch,store,onSelect,onClose:close,onNewChat,onRestoreDraft,sessionId,onOpenPage,toggleAuxiliary,auxiliaryCommandTitle}),...extensions.commands,
    {id:'extensions.settings',title:'打开扩展设置',run:()=>setExtensionSettings(true)},
    {id:'extensions.diagnostics',title:'查看扩展诊断',run:()=>setExtensionDiagnostics(true)}]
  const run=async(id:string)=>{try{await commands.find(command=>command.id===id)?.run()}catch(reason){setNotice(String(reason))}}
  useEffect(()=>{const resize=()=>{setWidth(window.innerWidth);setHeight(window.innerHeight)};window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[])
  useEffect(()=>{setShowRun(!state.active.panel)},[state.active.panel])
  useEffect(()=>{
    setPalette(false);cancelClose();setExtensionSettings(false);setExtensionDiagnostics(false);setContextMenu(undefined);setPluginMenu(null)
    document.querySelectorAll<HTMLElement>('.workbench-shell :popover-open').forEach(element=>element.hidePopover())
  },[applicationPage?.id,fullPage?.id,cancelClose])
  useEffect(()=>{
    const keyboard=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||!(event.ctrlKey||event.metaKey)||event.altKey||document.querySelector('dialog[open]'))return
      const key=event.key.toLowerCase()
      if(key==='p'){event.preventDefault();setPalette(true);return}
      if(!editorVisible)return
      const command=key==='s'?'document.save':key==='w'||event.key==='F4'?'document.close':key==='j'?'panel.toggle':key==='b'?(event.shiftKey?'auxiliary.toggle':'sidebar.toggle'):null
      if(command){event.preventDefault();void run(command)}
      if(event.key==='\\'){event.preventDefault();void run(event.shiftKey?'layout.down':'layout.right')}
      if(/^[1-9]$/.test(key)&&compactTabs.length&&groups[Number(key)-1]){event.preventDefault();showEditorArea(groups[Number(key)-1]);targets[groups[Number(key)-1]]?.querySelector<HTMLElement>('textarea,input,button')?.focus()}
    }
    // Electron owns its quit/drain transaction; a renderer veto after draining
    // would leave a cancelled quit with stopped servers. Tabs use our own dialog.
    const unload=(event:BeforeUnloadEvent)=>{if(!window.edenAgentDesktop&&store.anyDirty()){event.preventDefault();event.returnValue=''}}
    window.addEventListener('keydown',keyboard);window.addEventListener('beforeunload',unload)
    return()=>{window.removeEventListener('keydown',keyboard);window.removeEventListener('beforeunload',unload)}
  },[state,store,commands,editorVisible])
  const mainFileGroup=state.columnGroups?.file??primary
  const fileDestination=(group:string)=>group===sideEditorGroup?mainFileGroup:group
  const startPage=(visible:boolean,id?:string)=><WorkbenchStartPage key={`${storageKey}:${sessionId}`} sessionId={sessionId}
    visible={hydrated&&editorVisible&&visible} recentFiles={state.recentFiles??[]} recentSites={browser.recent}
    onOpenFile={onOpenFile&&hydrated?entry=>onOpenFile(entry,mainFileGroup):undefined}
    onOpenFiles={onOpenFile&&hydrated?()=>{
      dispatch({type:'open',group:sideEditorGroup,document:{id:`workspace:${sideEditorGroup}:${sessionId}`,kind:'workspace',title:'文件',sessionId}})
      if(id)close(id)
    }:undefined}
    onOpenBrowser={browser.available?async url=>{await browser.open(url);if(id)close(id)}:undefined}/>
  const group=(id:string,title:string,tabs=state.tabs.filter(tab=>tab.group===id),active=state.active[id],editable=false)=>{
    const selected=tabs.find(tab=>tab.id===active)
    const destination=id==='compact'?selected?.group??(sideEditorFocused?sideEditorGroup:previousEditorGroup):id
    const launcher=destination===sideEditorGroup
    const workspace=selected?.kind==='workspace'?selected:selected?.kind==='file'||selected?.kind==='shared-file'
      ?tabs.find(tab=>tab.kind==='workspace'&&tab.group===selected.group&&(tab.sessionId||sessionId)===selected.sessionId):undefined
    const treeSession=workspace?.sessionId||sessionId
    const treeOnly=destination===sideEditorGroup&&Boolean(workspace)
    const mainFile=treeOnly?state.tabs.find(tab=>tab.id===state.active[mainFileGroup]&&tab.sessionId===treeSession):selected
    return <WorkbenchGroup key={id} id={id} title={title} tabs={tabs} active={active??null} onTarget={bind} onToolbarTarget={bindToolbar}
      onFocus={id==='compact'?()=>focus(destination):focus} onSelect={onSelect} onClose={close} onMove={move} mainGroup={primary} dropGroup={destination}
      empty={launcher&&!active?startPage(true):undefined}
      workspaceTreeOnly={treeOnly}
      workspaceTree={workspace&&onOpenFile?{documentId:workspace.id,sessionId:treeSession,activePath:selected?.kind==='file'?selected.path:mainFile?.kind==='file'?mainFile.path:undefined,
        projectWorkspace:workspaceActions?.isProject(treeSession),onWorkspaceChanged:workspaceActions?.onChanged,
        onSelectSession:workspaceActions?id=>{
          workspaceActions.onSelect(id)
          if(!workspace.sessionId)dispatch({type:'select',id:workspace.id})
        }:undefined,
        activeShared:mainFile?.kind==='shared-file'?mainFile:undefined,onOpenSharedWorkspace,
        onPreviewShared:target=>dispatch({type:'open',group:fileDestination(destination),document:{
          ...target,id:['shared',target.sessionId,target.spaceId,target.fileId].join(':'),kind:'shared-file',title:target.relativePath.split('/').at(-1)! }}),
        reveal:treeOnly&&fileReveal?.sessionId===treeSession?fileReveal:undefined,
        visible:hydrated&&editorVisible,onOpenFile:entry=>onOpenFile(entry,fileDestination(destination),treeSession)}:undefined}
      onNewTab={launcher?()=>dispatch({type:'open',group:destination,document:{id:'start:'+crypto.randomUUID(),kind:'start',title:startTitle}}):undefined}
      drag={tabDrag} canSplit={editable} onTabContextMenu={target=>{
        if (store.entry(target.tabId).commands?.length) setContextMenu(target)
        else setPalette(true)
      }} dirty={id=>store.entry(id).dirty}
      onCloseGroup={closeGroup} canCloseSaved={id=>!store.entry(id).dirty&&!store.isSaving(id)}
      onMerge={editable&&mainGroups.length>1?()=>dispatch({type:'merge',group:id}):undefined}/>
  }
  const targetGroup=(tab:WorkbenchTab)=>compact&&groups.includes(tab.group)?'compact':tab.group
  const content=(tab:WorkbenchTab)=>{
    if(tab.kind==='chat'){
      const active=activeConversation?.id===tab.id
      return <div className="workbench-conversation-view" data-conversation-view="">
        <WorkbenchPhoneSlot.Provider value={active||settingsCall?.documentId===tab.id?registerPhone:null}>
          <ChatFileProvider sessionId={onOpenFile?tab.sessionId:''} visible={editorVisible&&visible(tab)}
            menuChanged={setFileMenu} notice={setNotice} open={entry=>onOpenFile?.(entry,mainFileGroup,tab.sessionId)}
            reveal={path=>{
              setFileReveal({sessionId:tab.sessionId,path})
              dispatch({type:'open',group:sideEditorGroup,document:{id:'workspace:'+sideEditorGroup+':'+tab.sessionId,kind:'workspace',title:'文件',sessionId:tab.sessionId}})
            }}>
            {hydrated&&renderConversation?.(tab,active)}
          </ChatFileProvider>
        </WorkbenchPhoneSlot.Provider>
      </div>
    }
    if(tab.kind==='start')return tab.group===sideEditorGroup?startPage(visible(tab),tab.id):null
    if(tab.kind==='workspace')return tab.group===sideEditorGroup?null:<WorkbenchWorkspacePlaceholder />
    if(tab.kind==='shared-file')return hydrated&&editorVisible&&visible(tab)
      ?<Suspense fallback={<p className="p-4 text-text-muted">正在打开共享文件…</p>}>
        <SharedFilePreview key={JSON.stringify([storageKey,tab.directoryRevision,tab.relativePath])} target={tab}/>
      </Suspense>:null
    if(tab.kind==='browser'){
      const page=browser.tabs[tab.id]
      return page&&<WorkbenchBrowserView tab={page} target={targets[targetGroup(tab)]??null} sessionId={sessionId} recent={browser.recent} nativePaused={Boolean(draggedTab)}
        visible={editorVisible&&visible(tab)&&!applicationPage?.motion&&!palette&&!confirmation&&!extensionSettings&&!extensionDiagnostics&&!pluginMenu&&!contextMenu&&!browser.linkMenu&&!fileMenu}/>
    }
    if(tab.kind==='file') {
      const editor=views.find(view=>view.module.document.apiVersion===2&&'renderer' in view.view&&view.view.renderer==='editor'
        &&view.view.filePatterns.some(pattern=>pattern.startsWith('*.')?tab.path.toLowerCase().endsWith(pattern.slice(1).toLowerCase()):tab.path.split(/[\\/]/).at(-1)===pattern))
      return <div className="h-full" onContextMenu={event=>{if(extensions.menus.some(menu=>menu.location==='editor/context')){event.preventDefault();setContextMenu({path:tab.path,x:event.clientX,y:event.clientY})}}}>
        {editor?<PluginUiSession sessionId={tab.sessionId}><PluginUiView view={editor} documentPath={tab.path}/></PluginUiSession>:<WorkspaceFileView sessionId={tab.sessionId} path={tab.path} title={tab.title}/>}</div>
    }
    if(tab.kind==='plugin'){
      if(!hydrated)return <p className="p-5 text-text-muted">正在恢复工作台…</p>
      const view=views.find(view=>view.key===tab.viewKey)
      return view?<PluginUiSession sessionId={tab.sessionId}><PluginUiView key={view.module.revision} view={view}/></PluginUiSession>:<p className="p-5 text-text-muted">扩展尚未加载或已停用。<button onClick={onManagePlugins}>打开插件管理</button></p>
    }
    return tab.page==='character'?portrait:null
  }
  const panel=<div className="workbench-panel-region" data-run={showRun} style={panelSide?{width:Math.min(state.panelWidth,width*.4)}:{height:Math.min(state.bottomHeight,typeof window==='undefined'?400:window.innerHeight*.55)}}>
    <button type="button" className="workbench-run-tab" aria-pressed={showRun} onClick={()=>setShowRun(true)}>运行记录</button>
    {group('panel','运行面板页面')}
    {showRun&&<WorkbenchDiagnostics sessionId={sessionId} running={running} onClose={()=>dispatch({type:'layout',patch:{bottomOpen:false}})}/>}
  </div>
  const extensionActivity=<WorkbenchExtensionActions menus={extensions.menus} location="activity"
    activeView={!applicationActive&&fullPage?.kind==='plugin'?fullPage.viewKey:undefined} onError={setNotice}/>
  const overlays=<>{palette&&<CommandPalette commands={commands} onClose={()=>setPalette(false)} onError={setNotice}/>}
    {confirmation&&<CloseDocumentDialog key={confirmation.tab.id} id={confirmation.tab.id} title={confirmation.tab.title} store={store}
      onClose={cancelClose} onDiscard={()=>finishClose(confirmation,true)} onSaved={()=>finishClose(confirmation,false)}/>}
    {extensionSettings&&<ExtensionSettings sessionId={extensionSessionId} onClose={()=>setExtensionSettings(false)}/>}
    {extensionDiagnostics&&<ExtensionDiagnostics onClose={()=>setExtensionDiagnostics(false)}/>}</>
  const pluginSurfaces=state.tabs.filter(tab=>tab.group==='application'||tab.group==='floating').map(tab=>{
    const element=<DocumentScope store={store} id={tab.id}><ExtensionContributionContext.Provider value={{sessionAvailable:Boolean(tab.sessionId),sessionRunning:tab.sessionId===sessionId&&running,activeView:tab.kind==='plugin'?tab.viewKey:undefined}}>{content(tab)}</ExtensionContributionContext.Provider></DocumentScope>
    return tab.group==='application'?<FullPagePluginSurface key={tab.id} tab={tab} visible={chatPresent&&fullPage?.id===tab.id} dirty={store.entry(tab.id).dirty}
      notice={notice||store.notice} onBack={()=>dispatch({type:'dismissApplication'})} onClose={()=>close(tab.id)} onSave={()=>void store.save(tab.id).catch(reason=>setNotice(String(reason)))}>{element}</FullPagePluginSurface>
      :<FloatingPluginSurface key={tab.id} tab={tab} store={store} onClose={()=>close(tab.id)}>{element}</FloatingPluginSurface>
  })
  return <BrowserLinkContext.Provider value={browser.available?browser.openLinkMenu:undefined}><ExtensionWorkbenchContext.Provider value={extensions.actions}><ExtensionContributionContext.Provider value={{sessionAvailable:Boolean(extensionSessionId),sessionRunning:running,activeView:focused?.kind==='plugin'?focused.viewKey:undefined}}><ExtensionActivityContext.Provider value={extensionActivity}><><div ref={shell} className="workbench-shell" data-compact={compact} style={{'--workbench-sidebar-width':sidebarWidth+'px','--workbench-side-width':sideWidth+'px'} as CSSProperties}>
    <header className={usesCustomMainTitlebar() ? 'workbench-titlebar desktop-drag-region' : 'workbench-titlebar'}>
      <div className="workbench-titlebar-start flex shrink-0 items-center gap-3">
        <WorkbenchApplicationMenu commands={commands} zoomPercent={zoom.percent} canSave={Boolean(focused&&store.entry(focused.id).save)}
          run={id=>{if(id==='sidebar.toggle'||id==='auxiliary.toggle'||id==='panel.toggle')showEditors();void run(id)}}/>
        <strong>Eden <span>工作台</span></strong>
        <div className="workbench-titlebar-shortcuts desktop-no-drag flex items-center gap-1">
          <button className="workbench-command" aria-label="打开工作台命令" onClick={()=>setPalette(true)}><Search size={15}/><span>命令</span></button>
          <WorkbenchPluginMenu mode={pluginMenu} onModeChange={setPluginMenu} onOpen={onOpenPlugin} onManage={onManagePlugins}/>
          {appearanceControl}
          {renderConversation&&<WorkbenchQueueControl key={sessionId||'draft'} sessionId={sessionId||undefined}/>}
          {renderConversation&&<WorkbenchPhoneControl key={phoneControl?.documentId} phone={phoneControl}/>}
        </div>
      </div>
      <div className="desktop-no-drag flex min-w-0 items-center">
        <div className="workbench-titlebar-tools flex min-w-0 items-center gap-1">
          <WorkbenchExtensionActions menus={extensions.menus} location="toolbar" onError={setNotice}/>
          {characterMenu&&<WorkbenchCharacterMenu {...characterMenu} portraitVisible={portraitVisible} onTogglePortrait={togglePortrait}
            onToggleEditing={()=>{
              showEditors()
              characterMenu.onToggleEditing()
              if(!characterMenu.editing&&portraitTab?.group==='panel')setShowRun(false)
            }}/>}
          <button className="workbench-icon" aria-label="切换侧边栏" title="切换侧边栏" aria-pressed={state.sidebarOpen} onClick={()=>{showEditors();void run('sidebar.toggle')}}><PanelLeft size={16}/></button>
          <button type="button" className="workbench-icon" aria-label={sideEditorTitle} title={sideEditorTitle}
            aria-expanded={Boolean(state.sideEditor?.open)} onClick={toggleSideEditor}><PanelRight size={16}/></button>
          {hasSideTools&&<button type="button" className="workbench-icon" aria-label={auxiliaryTool?'切换侧边工具':auxiliaryCommandTitle} title={auxiliaryCommandTitle}
            aria-controls={auxiliaryTool?'workbench-tool-sidebar':'workbench-extension-menu'}
            aria-expanded={auxiliaryTool?editorVisible&&auxiliary&&!portraitSelected:pluginMenu==='sidebar'}
            onClick={()=>void run('auxiliary.toggle')}><Wrench size={16}/></button>}
          <button className="workbench-icon" aria-label="切换运行面板" onClick={()=>{showEditors();void run('panel.toggle')}}><PanelBottom size={16}/></button>
        </div>
        <MainWindowControls />
      </div>
    </header>
    <div className="workbench-main" data-activity-rail={activityRail ? '' : undefined}>
    {activityRail?.(showEditorArea,revealSidebar)}
    <ApplicationPageLayout page={applicationPage} sessionId={sessionId} chat={chatSelection} editorVisible={editorVisible} editorPresent={editorPresent} pluginSurfaces={pluginSurfaces}>
    <div className="workbench-body">
      {!activityRail&&!sidebar&&extensions.menus.some(menu=>menu.location==='activity')&&<nav aria-label="扩展导航" className="flex w-16 shrink-0 flex-col border-r border-border">{extensionActivity}</nav>}
      <div className="workbench-sidebar" data-collapsed={sidebarWidth===64}>{sidebar}</div>
      {sidebarWidth>64&&<WorkbenchSeparator label="侧边栏宽度" value={sidebarWidth} min={Math.min(220,sidebarMax)} max={sidebarMax} onChange={sidebarWidth=>dispatch({type:'layout',patch:{sidebarWidth}})}/>}
      <div className="workbench-editors workbench-panel-layout" data-position={compact?'bottom':state.panelPosition}>
        <div className="workbench-primary-area">
        <div className="workbench-groups" role="region" aria-label="工作台标签页">{compact?group('compact',sideEditorFocused?'侧边面板':'工作台',compactTabs,single??null):<EditorGrid layout={displayLayout}
          onResize={(id,ratio)=>dispatch({type:'resize',id,ratio})}
          renderGroup={id=>group(id,id===sideEditorGroup?'侧边面板':mainGroups.length===1?'工作台':state.columnGroups?.chat===id?'会话分栏':state.columnGroups?.file===id?'文件分栏':
            '分栏 '+(mainGroups.indexOf(id)+1),undefined,undefined,id!==sideEditorGroup)}/>}</div>
        </div>
        {state.bottomOpen&&<><WorkbenchSeparator label={panelSide?'运行面板宽度':'运行面板高度'} value={panelSide?state.panelWidth:state.bottomHeight} min={120} max={panelSide?width*.4:500} horizontal={!panelSide} reverse={state.panelPosition==='right'||state.panelPosition==='bottom'} onChange={value=>dispatch({type:'layout',patch:panelSide?{panelWidth:value}:{bottomHeight:value}})}/>{panel}</>}
      </div>
      {auxiliary&&!sideOverlay&&<WorkbenchSeparator label={auxiliaryTitle+'宽度'} value={sideWidth} min={260} max={sideMax} reverse onChange={sideWidth=>dispatch({type:'layout',patch:{sideWidth}})}/>}
      <aside id="workbench-tool-sidebar" className="workbench-tool-sidebar" aria-label={auxiliaryTitle} hidden={!auxiliary} inert={!auxiliary} data-overlay={sideOverlay}>{group('auxiliary',auxiliaryTitle)}</aside>
    </div>
    <footer className="workbench-status"><span>{running?'● 任务执行中':'就绪'}</span>{extensions.statusItems.filter(item=>item.alignment==='left').map(item=><button key={item.key} disabled={!item.command} onClick={()=>void Promise.resolve(item.command?.run()).catch(reason=>setNotice(String(reason)))}>{item.text}</button>)}<span role={error||notice?'alert':undefined}>{error||notice||store.notice||'Ctrl+Shift+P 打开命令 · 拖动标签或分隔线调整布局'}</span>{error&&onRetry&&<button onClick={onRetry}>重新连接工作台</button>}{extensions.operations.map(item=><button key={item.id} data-extension-running={item.execution.status().runningOperations>0} onClick={()=>item.controller.abort()}>{item.title} · 取消</button>)}{extensions.statusItems.filter(item=>item.alignment==='right').map(item=><button key={item.key} disabled={!item.command} onClick={()=>void Promise.resolve(item.command?.run()).catch(reason=>setNotice(String(reason)))}>{item.text}</button>)}<button onClick={()=>void run('panel.toggle')}>运行记录</button></footer>
    {layoutTabs.map(tab=>{
      const groupId=targetGroup(tab)
      return <WorkbenchSurface key={tab.id} target={targets[groupId]??null} toolbarTarget={toolbarTargets[groupId]} visible={editorPresent&&visible(tab)} name={tab.id} onActivate={()=>focus(tab.group)}><DocumentScope store={store} id={tab.id}>{content(tab)}</DocumentScope></WorkbenchSurface>
    })}
    {typeof document==='undefined'&&children}
    {contextMenu && 'tabId' in contextMenu && <FileTabMenu target={contextMenu} commands={store.entry(contextMenu.tabId).commands}
      onClose={()=>setContextMenu(undefined)} onMore={()=>setPalette(true)}/>}
    {contextMenu && 'path' in contextMenu && <ContextMenu label="文件扩展操作" x={contextMenu.x} y={contextMenu.y} onClose={()=>setContextMenu(undefined)}>
      {extensions.menus.filter(menu=>menu.location==='editor/context').map(menu=><button key={menu.command.id} role="menuitem" className="flex items-center gap-2 p-2" onClick={()=>{setContextMenu(undefined);void Promise.resolve(menu.command.run([contextMenu.path])).catch(reason=>setNotice(String(reason)))}}>
        <ExtensionIcon icon={menu.icon} />{menu.command.title}</button>)}<button role="menuitem" onClick={()=>setContextMenu(undefined)}>关闭</button>
    </ContextMenu>}
    </ApplicationPageLayout>
    </div>
  </div>
    {typeof document==='undefined'?overlays:createPortal(overlays,document.body)}
    {browser.linkMenu && <ContextMenu label="网页链接" x={browser.linkMenu.x} y={browser.linkMenu.y} onClose={browser.closeLinkMenu}>
      <button type="button" role="menuitem" onClick={()=>{
        const url=browser.linkMenu?.url
        browser.closeLinkMenu()
        if(url)void browser.open(url).catch(reason=>setNotice(String(reason)))
      }}>在工作台打开</button>
    </ContextMenu>}
  </></ExtensionActivityContext.Provider></ExtensionContributionContext.Provider></ExtensionWorkbenchContext.Provider></BrowserLinkContext.Provider>
}
