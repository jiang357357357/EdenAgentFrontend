import { usePopupDismiss } from '../feedback/use-popup-dismiss'
import { navigateMenu } from '../feedback/menu-navigation'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Ellipsis, Globe, RotateCw, Square } from 'lucide-react'
import { browserCommand, type BrowserTabState, type RecentBrowserSite } from './workbench-browser'
import { useBrowserLayout } from './use-browser-layout'
import './workbench-browser.css'

export function WorkbenchBrowserView({ tab, target, visible, sessionId, recent, nativePaused = false }: {
  tab: BrowserTabState; target: HTMLElement | null; visible: boolean; sessionId: string; recent: RecentBrowserSite[]; nativePaused?: boolean
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(tab.url)
  const [editing, setEditing] = useState(false)
  const [more, setMore] = useState(false)
  const [notice, setNotice] = useState('')
  useBrowserLayout(tab.id, viewport, visible && !nativePaused && !more && !tab.error && !!tab.url, target)

  function focusAddress() {
    input.current?.focus()
    input.current?.select()
  }
  useEffect(() => { if (!editing) setDraft(tab.url) }, [editing, tab.url])
  useEffect(() => {
    if (visible && !tab.url) input.current?.focus()
    if (!visible) setMore(false)
  }, [visible, tab.url])

  function run(action: string, args = {}) {
    setNotice('')
    return browserCommand(action, { id: tab.id, ...args }).then(() => true, (error: Error) => {
      setNotice(error.message)
      return false
    })
  }
  useEffect(() => window.edenAgentDesktop?.onWorkbenchBrowser?.(event => {
    if (event.type !== 'shortcut' || event.id !== tab.id) return
    if (event.action === 'address') focusAddress()
    if (event.action === 'reload') void run('reload')
  }), [tab.id])
  usePopupDismiss(menu, () => menu.current?.querySelector('button') ?? null, () => setMore(false), more)
  const navigate = (url: string) => {
    void run('navigate', { url }).then(success => { if (success) setEditing(false) })
  }
  const menuAction = (action: string, args = {}) => { setMore(false); void run(action, args) }
  return <section className="workbench-browser" aria-label="工作台浏览器" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'l') {
      event.preventDefault()
      setMore(false)
      focusAddress()
    }
  }}>
    <form className="workbench-browser-bar" data-loading={tab.loading ? '' : undefined} onSubmit={event => {
      event.preventDefault()
      if (draft.trim()) navigate(draft.trim())
    }}>
      <button type="button" title="后退" aria-label="后退" disabled={!tab.canBack} onClick={() => void run('back')}><ArrowLeft size={16} /></button>
      <button type="button" title="前进" aria-label="前进" disabled={!tab.canForward} onClick={() => void run('forward')}><ArrowRight size={16} /></button>
      <button type="button" title={tab.loading ? '停止' : '刷新'} aria-label={tab.loading ? '停止' : '刷新'} disabled={!tab.url}
        onClick={() => void run(tab.loading ? 'stop' : 'reload')}>{tab.loading ? <Square size={14} /> : <RotateCw size={15} />}</button>
      <input ref={input} value={draft} aria-label="网页地址" placeholder="输入网址" autoComplete="off" spellCheck={false}
        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={event => setDraft(event.target.value)} />
      {tab.shared && <button type="button" className="workbench-browser-share"
        disabled={tab.shared.paused && tab.shared.sessionId !== sessionId}
        title={tab.shared.paused ? '恢复共享给当前对话' : tab.shared.ready ? '已共享给对话，点击接管' : '正在连接对话，点击可取消 Agent 访问'}
        onClick={() => void run(tab.shared?.paused ? 'share' : 'takeover', { sessionId })}>
        {tab.shared.paused ? '继续共享' : tab.shared.ready ? '接管' : '暂停共享'}
      </button>}
      <div ref={menu} className="workbench-browser-menu-anchor">
        <button type="button" aria-label="网页操作" title={tab.shared?.ready && !tab.shared.paused ? '已共享给对话' : '网页操作'}
          aria-haspopup="menu" aria-expanded={more} onClick={() => setMore(!more)}><Ellipsis size={18} /></button>
        {more && <div role="menu" aria-label="网页操作" className="eden-menu workbench-browser-menu surface-scrollbars" onKeyDown={navigateMenu}>
          <button type="button" role="menuitem" disabled={!tab.url} onClick={() => menuAction('copy')}>复制地址</button>
          <button type="button" role="menuitem" disabled={!tab.url} onClick={() => menuAction('external')}>在系统浏览器打开</button>
          <button type="button" role="menuitem" disabled={!tab.url || !sessionId || !!tab.error || tab.loading}
            onClick={() => menuAction('share', { sessionId })}>共享给当前对话</button>
          {tab.shared && <button type="button" role="menuitem" onClick={() => menuAction('unshare')}>结束共享</button>}
        </div>}
      </div>
    </form>
    {notice && <div role="alert" className="workbench-browser-notice">{notice}</div>}
    <div className="workbench-browser-viewport" ref={viewport} aria-busy={tab.loading} data-start={!tab.url ? '' : undefined}>
      {!tab.url && <div className="workbench-browser-start">
        {recent.length > 0 ? <div className="workbench-browser-recent">
          <h2>最近访问</h2>
          <ul>{recent.map(site => <li key={site.host}>
            <button type="button" title={site.url} className="workbench-browser-site" onClick={() => navigate(site.url)}>
              <Globe size={17} aria-hidden="true" />
              <span>{site.host}</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </li>)}</ul>
        </div> : <button type="button" className="workbench-browser-start-action" onClick={focusAddress}>
          <Globe size={19} aria-hidden="true" /><span>输入网址</span><kbd aria-hidden="true">Ctrl+L</kbd>
        </button>}
      </div>}
      {tab.error && <div className="workbench-browser-empty" role="alert"><span>{tab.error}</span>
        <button type="button" onClick={() => void run('reload')}>重新加载</button></div>}
    </div>
  </section>
}
