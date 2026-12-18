import { PanelDialog } from '../feedback/PanelDialog'
import { useRef, useState } from 'react'
import { FilePenLine } from 'lucide-react'
import { ExtensionIcon } from '../plugin-ui/ExtensionIcon'
import { ConfirmDialog } from '../feedback/ActionDialog'
import type { DocumentLifecycle } from './document-lifecycle'
export interface WorkbenchCommand { id: string; title: string; icon?: string; shortcut?: string; checked?: boolean; run(args?: import('@eden/api').JsonValue[]): void | Promise<void> }
export function CommandPalette({ commands, onClose, onError }: { commands: WorkbenchCommand[]; onClose(): void; onError(message: string): void }) {
  const [query,setQuery]=useState(''), [index,setIndex]=useState(0)
  const results = useRef<HTMLDivElement>(null)
  const items=commands.filter(item=>item.title.toLowerCase().includes(query.toLowerCase()))
  const run=async(command:WorkbenchCommand)=>{onClose();try{await command.run()}catch(reason){onError(String(reason))}}
  return <PanelDialog title="工作台命令" layout="custom" size="medium" className="workbench-palette" onClose={onClose}>
    <input data-initial-focus aria-label="搜索命令和页面" placeholder="搜索命令或打开的页面…" value={query} onChange={event=>{setQuery(event.target.value);setIndex(0)}}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const next = items.length ? (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length : 0
          setIndex(next)
          results.current?.children[next]?.scrollIntoView({ block: 'nearest' })
        }
        if (event.key === 'Enter' && items[index]) { event.preventDefault(); void run(items[index]) }
      }}/>
    <div ref={results} role="listbox" aria-label="命令结果" className="surface-scrollbars">
      {items.map((command,i)=><button type="button" key={command.id} role="option" aria-selected={i===index} onMouseEnter={()=>setIndex(i)} onClick={()=>void run(command)}>
        <span className="flex items-center gap-2">{command.icon && <ExtensionIcon icon={command.icon} />}{command.title}</span>
        <kbd>{command.shortcut}</kbd></button>)}
      {!items.length&&<p className="p-4 text-sm text-text-muted">没有匹配的命令或页面。</p>}
    </div>
    <button type="button" className="sr-only" onClick={onClose}>关闭命令面板</button>
  </PanelDialog>
}
export function CloseDocumentDialog({ id, title, store, onClose, onDiscard, onSaved }: {
  id:string;title:string;store:DocumentLifecycle;onClose():void;onDiscard():void;onSaved():void
}) {
  const entry = store.entry(id)
  const saveLabel = entry.saveLabel?.includes('聊天草稿') ? '保留本机草稿并关闭' : '保存并关闭'
  return <ConfirmDialog className="workbench-close-dialog" ariaLabel="关闭未保存页面" icon={FilePenLine}
    title={entry.save ? '关闭前保存修改？' : '放弃修改并关闭？'} message={<><strong>“{title}”</strong> 有未保存的修改。</>}
    action={entry.save ? saveLabel : '放弃修改并关闭'} pendingLabel="正在保存…" danger={!entry.save}
    discard={entry.save ? { label: '放弃修改并关闭', onClick: onDiscard } : undefined}
    onSubmit={() => { if (entry.save) return store.save(id) }}
    onSuccess={entry.save ? onSaved : onDiscard} onClose={onClose} />
}
