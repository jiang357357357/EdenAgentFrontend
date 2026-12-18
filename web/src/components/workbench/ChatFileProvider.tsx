import { ContextMenu } from '../feedback/ContextMenu'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, FileText, FolderOpen } from 'lucide-react'
import { ChatFileContext, type FileLinkActions } from '../chat/message/ChatFileLink'
import { getWorkspace, resolveWorkspaceLink, type WorkspaceEntry } from '../../lib/agent-client'
import { showDesktopWorkspaceItem } from '../../lib/desktop-window'
import { getRuntimeOriginRevision } from '../../lib/runtime-origin'
import { copyReplyText } from '../../lib/reply-copy'
import { subscribeWorkspaceScope } from '../../lib/workspace-scope-events'

type Target = Awaited<ReturnType<typeof resolveWorkspaceLink>>
interface Props {
  children: ReactNode
  sessionId: string
  visible: boolean
  open(entry: WorkspaceEntry): void
  reveal(path: string): void
  notice(message: string): void
  menuChanged(open: boolean): void
}
interface Menu {
  target: Target
  button: HTMLButtonElement
  x: number
  y: number
  current(): boolean
}

export function ChatFileProvider(props: Props) {
  const { sessionId, visible } = props
  const owner = useRef(props)
  owner.current = props
  const sequence = useRef(0)
  const [menu, setMenu] = useState<Menu>()
  const root = useRef<Promise<string> | undefined>(undefined)
  useLayoutEffect(() => {
    const reset = () => {
      sequence.current++
      root.current = undefined
      setMenu(undefined)
    }
    reset()
    const unsubscribe = subscribeWorkspaceScope(window, sessionId, reset)
    return () => { sequence.current++; unsubscribe() }
  }, [sessionId, visible])
  useLayoutEffect(() => {
    if (!menu) return
    owner.current.menuChanged(true)
    return () => owner.current.menuChanged(false)
  }, [menu])

  const actions = useMemo<FileLinkActions>(() => ({
    async fullPath(path) {
      if (!sessionId || !owner.current.visible) return path
      const revision = getRuntimeOriginRevision()
      const pending = root.current ??= getWorkspace(sessionId).then(info => info.status === 'ready' ? info.path : '').catch(() => '')
      const base = await pending
      if (pending !== root.current) return path
      if (!base || revision !== getRuntimeOriginRevision()) {
        root.current = undefined
        return path
      }
      const separator = base.includes('\\') ? '\\' : '/'
      return base.replace(/[\\/]$/, '') + separator + path.replace(/^\.[\\/]/, '').replace(/[\\/]/g, separator)
    },
    async activate(path, button, position) {
      if (!sessionId || !owner.current.visible) return
      const id = ++sequence.current, revision = getRuntimeOriginRevision()
      const current = () => sequence.current === id && revision === getRuntimeOriginRevision() &&
        owner.current.visible && owner.current.sessionId === sessionId && button.isConnected
      owner.current.notice('')
      try {
        const target = await resolveWorkspaceLink(sessionId, path)
        if (!current()) return
        button.title = target.path
        if (position) setMenu({ target, button, current, ...position })
        else await display(target, false, owner.current)
      } catch (error) {
        if (current()) owner.current.notice(error instanceof Error ? error.message : '无法打开此链接')
      }
    },
  }), [sessionId])

  const choose = async (action: 'open' | 'show' | 'copy') => {
    setMenu(undefined)
    if (!menu?.current()) return
    const { target, current } = menu
    try {
      if (action === 'copy') {
        await copyReplyText(target.path)
        if (current()) owner.current.notice('已复制路径')
      } else {
        const latest = await resolveWorkspaceLink(sessionId, target.path)
        if (!current()) return
        if (latest.root !== target.root || latest.path !== target.path) throw new Error('文件位置已变更，请重新打开')
        await display(latest, action === 'show', owner.current)
      }
    } catch (error) {
      if (current()) owner.current.notice(error instanceof Error ? error.message : '文件操作失败')
    }
  }

  return <ChatFileContext.Provider value={sessionId ? actions : null}>
    {props.children}
    {menu && <ContextMenu label="文件操作" x={menu.x} y={menu.y} anchor={menu.button} onClose={() => setMenu(undefined)}>
        {!menu.target.binary && menu.target.type === 'file' &&
          <button type="button" role="menuitem" onClick={() => void choose('open')}><FileText size={15}/>打开文件</button>}
        <button type="button" role="menuitem" onClick={() => void choose('show')}>
          <FolderOpen size={15}/>{window.edenAgentDesktop
            ? menu.target.type === 'directory' ? '打开文件夹' : '在资源管理器中显示'
            : '在工作区中显示'}</button>
        <button type="button" role="menuitem" onClick={() => void choose('copy')}><Copy size={15}/>复制路径</button>
    </ContextMenu>}
  </ChatFileContext.Provider>
}

async function display(target: Target, reveal: boolean, owner: Props) {
  if (!reveal && target.type === 'file' && !target.binary) {
    owner.open({ name: target.name, path: target.path, type: 'file', size: target.size })
  } else if (window.edenAgentDesktop) {
    await showDesktopWorkspaceItem(target.root, target.path, target.type)
  } else owner.reveal(target.path)
}
