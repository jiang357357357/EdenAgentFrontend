import { ArrowRight, FileText, Folder, Globe, Search } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { listWorkspaceDirectory, type WorkspaceDirectory, type WorkspaceEntry } from '../../lib/agent-client'
import type { RecentBrowserSite } from './workbench-browser'
import type { RecentWorkspaceFile } from './workbench-state'
import './workbench-start.css'

function webAddress(input: string) {
  if (/^https?:\/\//i.test(input)) return input
  if (/^(?:www\.|localhost(?=[:/]|$))/i.test(input) || /^[\w.-]+\.(?:com|cn|org|net|io|dev|edu|gov|ai)(?=[:/?#]|$)/i.test(input)) return `https://${input}`
}

function fileQuery(query: string, folder: string) {
  const normalized = query.replaceAll('\\', '/')
  const slash = normalized.lastIndexOf('/')
  if (slash < 0) return { path: folder, name: normalized.toLocaleLowerCase() }
  const prefix = normalized.slice(0, slash + 1)
  const absolute = /^(?:[a-z]:)?\//i.test(prefix)
  return { path: folder && !absolute ? `${folder}/${prefix}` : prefix, name: normalized.slice(slash + 1).toLocaleLowerCase() }
}

function useStartDirectory(sessionId: string, path: string, enabled: boolean) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; directory?: WorkspaceDirectory; error?: string }>()
  const key = JSON.stringify([sessionId, path, revision])
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string; sessionID?: string }>).detail
      if ((detail?.sessionId ?? detail?.sessionID) === sessionId) setRevision(value => value + 1)
    }
    window.addEventListener('edenagent:workspace-changed', changed)
    return () => window.removeEventListener('edenagent:workspace-changed', changed)
  }, [sessionId])
  useEffect(() => {
    if (!enabled || !sessionId) return
    let active = true
    const timer = window.setTimeout(() => {
      void listWorkspaceDirectory(sessionId, path).then(directory => {
        if (active) setResult({ key, directory })
      }, (reason: unknown) => {
        if (active) setResult({ key, error: reason instanceof Error ? reason.message : String(reason) })
      })
    }, 180)
    return () => { active = false; window.clearTimeout(timer) }
  }, [enabled, key, path, sessionId])
  return result?.key === key ? result : undefined
}

export function WorkbenchStartPage({ sessionId, visible, recentFiles, recentSites, onOpenFile, onOpenFiles, onOpenBrowser }: {
  sessionId: string; visible: boolean; recentFiles: RecentWorkspaceFile[]; recentSites: RecentBrowserSite[]
  onOpenFile?(entry: WorkspaceEntry): void
  onOpenFiles?(): void
  onOpenBrowser?(url?: string): Promise<void>
}) {
  const [input, setInput] = useState(''), [folder, setFolder] = useState(''), [browsing, setBrowsing] = useState(false)
  const [notice, setNotice] = useState(''), [opening, setOpening] = useState(false)
  const query = input.trim(), url = webAddress(query), files = !url && (browsing || Boolean(query))
  const lookup = fileQuery(query, folder)
  const result = useStartDirectory(sessionId, lookup.path, visible && files && !!onOpenFile)
  const directory = result?.directory
  const matches = directory?.entries.filter(entry => entry.name.toLocaleLowerCase().includes(lookup.name)) ?? []
  const openWeb = async (address?: string) => {
    if (!onOpenBrowser || opening) return
    setNotice(''); setOpening(true)
    try { await onOpenBrowser(address) }
    catch (reason) { setNotice(reason instanceof Error ? reason.message : String(reason)) }
    finally { setOpening(false) }
  }
  function choose(entry: WorkspaceEntry) {
    if (entry.type === 'file') onOpenFile?.(entry)
    else { setFolder(entry.path); setInput(''); setBrowsing(true) }
  }
  function resetFolder() {
    setInput(''); setFolder(''); setBrowsing(true)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (url) { void openWeb(url); return }
    const entry = matches.find(item => item.name.toLocaleLowerCase() === lookup.name) ?? matches[0]
    if (entry && query) choose(entry)
  }
  const fileHistory = onOpenFile ? recentFiles.filter(file => file.sessionId === sessionId).slice(0, 4) : []
  return <section className="workbench-start surface-scrollbars" aria-label="新标签页首页">
    <div className="workbench-start-content">
      <form className="workbench-start-search" onSubmit={submit}>
        <Search size={19} aria-hidden="true" />
        <input type="search" spellCheck={false} autoComplete="off" value={input}
          aria-label={onOpenBrowser ? '搜索文件或输入网址' : '搜索文件'} placeholder={onOpenBrowser ? '搜索文件或输入网址' : '搜索文件'}
          onChange={event => { setInput(event.target.value); setNotice('') }} />
        {query && (url ? !!onOpenBrowser : !!matches.length) && <button type="submit" aria-label={url ? '打开输入的网址' : '打开匹配条目'} disabled={opening}><ArrowRight size={17} /></button>}
      </form>
      {(onOpenFiles || onOpenBrowser) && <div className="workbench-start-actions">
        {onOpenFiles && <button type="button" onClick={onOpenFiles} title="工作区文件和共享资料库"><Folder size={19} />浏览文件</button>}
        {onOpenBrowser && <button type="button" disabled={opening} onClick={() => void openWeb(url)}><Globe size={19} />打开网页</button>}
      </div>}
      {notice && <p className="workbench-start-notice" role="alert">{notice}</p>}
      {files ? <div className="workbench-start-results" aria-busy={!!sessionId && !!onOpenFile && !result}>
        <div className="workbench-start-heading"><h2>{browsing && !query ? '工作区文件' : '文件结果'}</h2>
          {(folder || lookup.path) && <button type="button" onClick={resetFolder}>回到根目录</button>}</div>
        {!sessionId || !onOpenFile || result?.error ? <p role="status">{result?.error ? '无法读取工作区文件' : '请先选择工作区'}</p>
          : !result ? <p role="status">正在读取…</p>
          : !matches.length ? <p role="status">没有匹配的文件</p>
          : <ul>{matches.slice(0, 40).map(entry => <li key={entry.path}>
            <button type="button" title={entry.path} onClick={() => choose(entry)}>{entry.type === 'file' ? <FileText size={17} /> : <Folder size={17} />}<span>{entry.name}</span></button>
          </li>)}</ul>}
      </div> : !!(fileHistory.length || recentSites.length) && <div className="workbench-start-results">
        <div className="workbench-start-heading"><h2>最近打开</h2></div>
        <ul>{fileHistory.map(file => <li key={file.path}>
          <button type="button" title={file.path} onClick={() => onOpenFile?.({ name: file.title, path: file.path, type: 'file', size: null })}><FileText size={17} /><span>{file.title}</span></button>
        </li>)}{recentSites.slice(0, 4).map(site => <li key={site.host}>
          <button type="button" title={site.url} disabled={opening} onClick={() => void openWeb(site.url)}><Globe size={17} /><span>{site.host}</span></button>
        </li>)}</ul>
      </div>}
    </div>
  </section>
}
