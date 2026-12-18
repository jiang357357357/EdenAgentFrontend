import { Copy, FileText, FolderOpen } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { createSharedWorkspaceClient, type SharedFile, type SharedFileTarget } from '../../lib/shared-workspace-client'
import { copyReplyText } from '../../lib/reply-copy'
import { showDesktopWorkspaceItem } from '../../lib/desktop-window'
import { FileTreeRow } from '../layout/FileTreeControls'
import { ContextMenu } from '../feedback/ContextMenu'
import type { SharedWorkspaceScope } from './use-shared-workspace'

interface SharedDirectory {
  folders: Map<string, SharedDirectory>
  files: { name: string; file: SharedFile }[]
  containsSelection?: boolean
}

function buildTree(files: SharedFile[], query: string, selected?: string): SharedDirectory {
  const root: SharedDirectory = { folders: new Map(), files: [] }
  for (const file of files) {
    if (file.deleted || !file.path.toLocaleLowerCase().includes(query)) continue
    const parts = file.path.split('/')
    const name = parts.pop()
    if (!name) continue
    let directory = root
    for (const part of parts) {
      let folder = directory.folders.get(part)
      if (!folder) {
        folder = { folders: new Map(), files: [] }
        directory.folders.set(part, folder)
      }
      if (file.fileId === selected) folder.containsSelection = true
      directory = folder
    }
    directory.files.push({ name, file })
  }
  return root
}

type Menu = { target: SharedFileTarget; x: number; y: number; anchor: HTMLButtonElement }
interface Props {
  scope: SharedWorkspaceScope
  spaceId: string
  directoryRevision: string
  revision: number
  lastSync: number | null
  isCurrent(): boolean
  filter: string
  selected?: SharedFileTarget
  onPreview(target: SharedFileTarget): void
}

export function SharedWorkspaceFiles({ scope, spaceId, directoryRevision, revision, lastSync, isCurrent, filter, selected, onPreview }: Props) {
  const { sessionId, directoryPath } = scope
  const client = useMemo(() => createSharedWorkspaceClient(directoryPath, sessionId), [directoryPath, sessionId])
  const [files, setFiles] = useState<SharedFile[]>()
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [retry, setRetry] = useState(0)
  const [menu, setMenu] = useState<Menu>()
  const action = useRef(0)
  const query = filter.trim().toLocaleLowerCase()
  const selectedId = selected?.spaceId === spaceId && selected.directoryRevision === directoryRevision ? selected.fileId : undefined
  const tree = useMemo(() => files && buildTree(files, query, selectedId), [files, query, selectedId])
  useEffect(() => {
    let active = true
    const current = () => active && isCurrent() && client.isCurrent()
    setError(''); setMenu(undefined)
    const load = async () => {
      try {
        const indexed = await client.files()
        if (!current()) return
        const status = await client.status()
        if (!current()) return
        if (!status.available || !status.bound || status.spaceId !== spaceId) throw new Error('共享资料库已切换，请刷新目录')
        setFiles(indexed)
      } catch (reason) {
        if (!current()) return
        setFiles(undefined)
        setError(reason instanceof Error ? reason.message : '读取共享文件失败')
      }
    }
    void load()
    return () => { active = false; action.current++ }
  }, [client, isCurrent, lastSync, retry, revision, spaceId])

  const select = (file: SharedFile, event?: MouseEvent<HTMLButtonElement>) => {
    if (!isCurrent()) return
    action.current++
    setFeedback('')
    const target = { sessionId, directoryPath, directoryRevision, spaceId, fileId: file.fileId, relativePath: file.path }
    if (!event) { onPreview(target); return }
    event.preventDefault()
    const anchor = event.currentTarget, bounds = anchor.getBoundingClientRect()
    setMenu({ target, anchor, x: event.clientX || bounds.left, y: event.clientY || bounds.bottom })
  }
  const choose = async (operation: 'open' | 'show' | 'copy') => {
    setMenu(undefined)
    if (!menu || !isCurrent() || !menu.anchor.isConnected) return
    if (operation === 'open') { onPreview(menu.target); return }
    const id = ++action.current
    const current = () => isCurrent() && client.isCurrent() && id === action.current
    try {
      const location = await client.fileView(menu.target, false)
      if (!current()) return
      if (operation === 'show') await showDesktopWorkspaceItem(location.root, location.path, 'file')
      else {
        await copyReplyText(location.path)
        if (current()) setFeedback('已复制路径')
      }
    } catch (reason) {
      if (current()) setFeedback(reason instanceof Error ? reason.message : '文件操作失败')
    }
  }

  if (error) return <p role="alert">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>重试</button></p>
  if (!tree) return <p role="status">正在读取共享文件…</p>
  if (!tree.folders.size && !tree.files.length) return <p role="status">{query ? '没有匹配的共享文件' : '暂无共享文件'}</p>
  return <>
    {feedback && <p role="status">{feedback}</p>}
    <SharedDirectoryList key={query ? 'search' : 'browse'} directory={tree} depth={0} searching={!!query} select={select}
      selected={selectedId} />
    {menu && <ContextMenu label="共享文件操作" x={menu.x} y={menu.y} anchor={menu.anchor} onClose={() => setMenu(undefined)}>
      <button type="button" role="menuitem" onClick={() => void choose('open')}><FileText size={15} />打开文件</button>
      {window.edenAgentDesktop && <button type="button" role="menuitem" onClick={() => void choose('show')}><FolderOpen size={15} />在资源管理器中显示</button>}
      <button type="button" role="menuitem" onClick={() => void choose('copy')}><Copy size={15} />复制路径</button>
    </ContextMenu>}
  </>
}

const compareNames = new Intl.Collator('zh-CN', { numeric: true }).compare

interface Branch {
  directory: SharedDirectory
  depth: number
  selected?: string
  searching: boolean
  select(file: SharedFile, event?: MouseEvent<HTMLButtonElement>): void
}

function SharedDirectoryList(props: Branch) {
  const { directory, depth, select, selected } = props
  const folders = [...directory.folders].sort(([left], [right]) => compareNames(left, right))
  const files = [...directory.files].sort((left, right) => compareNames(left.name, right.name))
  return <ul>
    {folders.map(([name, folder]) => <SharedFolder {...props} key={name} name={name} directory={folder} />)}
    {files.map(({ name, file }) => <li key={file.fileId}>
      <FileTreeRow name={name} path={file.path} depth={depth} selected={selected === file.fileId}
        onClick={() => select(file)} onContextMenu={event => select(file, event)} />
    </li>)}
  </ul>
}

function SharedFolder({ name, ...props }: Branch & { name: string }) {
  const [open, setOpen] = useState(props.searching || !!props.directory.containsSelection)
  useEffect(() => {
    if (props.directory.containsSelection) setOpen(true)
  }, [props.selected, props.directory.containsSelection])
  return <li>
    <FileTreeRow name={name} path={name} depth={props.depth} selected={false} expanded={open} onClick={() => setOpen(value => !value)} />
    {open && <SharedDirectoryList {...props} depth={props.depth + 1} />}
  </li>
}
