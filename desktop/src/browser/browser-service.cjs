const { createHash, randomUUID } = require('node:crypto')
const { allowedAddress, protectedAddress } = require('./navigation.cjs')
const { applyBrowserBounds, parseBrowserBounds } = require('./view-layout.cjs')
const { createBrowserTab, removeBrowserTab } = require('./browser-tab.cjs')
const { createDesktopBrowserHost } = require('./host.cjs')

function createWorkbenchBrowser({ WebContentsView, session, shell, clipboard, getWindow, getAccount,
  isInternalUrl, protectedOrigins, capability, coreToken }) {
  const tabs = new Map()
  const sessions = new Set()
  let scope, currentConversation, restrictedOrigins = []

  const approve = raw => allowedAddress(raw, restrictedOrigins).href
  const state = tab => {
    const navigation = tab.crashed ? null : tab.view?.webContents.navigationHistory
    return { id: tab.id, url: tab.url, title: tab.title.slice(0, 500), loading: tab.loading, error: tab.error,
      canBack: navigation?.canGoBack() ?? false, canForward: navigation?.canGoForward() ?? false,
      shared: tab.shared ? { sessionId: tab.shared.sessionId, paused: tab.shared.paused, ready: host.sharedReady(tab) } : null }
  }
  function send(event) {
    const window = getWindow()
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()
      && isInternalUrl(window.webContents.getURL())) window.webContents.send('eden-agent-workbench-browser', event)
  }
  function notify(tab, action) {
    send(action ? { type: 'shortcut', id: tab.id, action } : { type: 'change', tab: state(tab) })
  }

  function partition() {
    const key = createHash('sha256').update(JSON.stringify([scope.origin, scope.account])).digest('hex')
    const profile = session.fromPartition('persist:eden-workbench-browser-' + key)
    if (!sessions.has(profile)) {
      sessions.add(profile)
      profile.setPermissionCheckHandler(() => false)
      profile.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      profile.webRequest.onBeforeRequest((details, callback) => {
        const url = URL.parse(details.url)
        callback({ cancel: !url || protectedAddress(url, restrictedOrigins) })
      })
      profile.on('will-download', (event, _item, contents) => {
        event.preventDefault()
        const tab = [...tabs.values()].find(value => value.view?.webContents === contents)
        if (tab) {
          tab.error = '请在系统浏览器中下载此文件'
          applyBrowserBounds(getWindow(), tab)
          notify(tab)
        }
      })
    }
    return profile
  }
  function revoke(tab) {
    host.cancelTab(tab.id)
    if (tab.shared) tab.shared.paused = true
    tab.shareRevision++
    host.publish()
  }
  function install(tab) {
    createBrowserTab({ WebContentsView, browserSession: partition(), window: getWindow(), tab, approve, notify,
      openPopup: (parent, raw) => {
        setImmediate(() => {
          if (tabs.get(parent.id) !== parent) return
          try { open(raw, true) } catch { /* Chromium can request non-web windows. */ }
        })
      },
      onNavigation: (value, crashed) => {
        if (value.shared && (crashed || site(value.url) !== value.shared.site)) revoke(value)
        else host.publish()
      } })
  }
  function navigate(tab, raw) {
    const address = approve(raw)
    const requestId = ++tab.navigationRequest
    tab.documentRevision++
    if (tab.crashed) {
      removeBrowserTab(getWindow(), tab)
      tab.crashed = false
      install(tab)
    }
    if (tab.shared && site(address) !== tab.shared.site) revoke(tab)
    tab.url = address
    tab.error = ''
    tab.loading = true
    const contents = tab.view.webContents
    applyBrowserBounds(getWindow(), tab)
    notify(tab)
    void contents.loadURL(address).catch(error => {
      if (tab.view?.webContents !== contents || requestId !== tab.navigationRequest
        || tab.url !== address || error?.code === 'ERR_ABORTED' || tab.error) return
      tab.loading = false
      tab.error = '网页加载失败，请检查地址或网络'
      applyBrowserBounds(getWindow(), tab)
      notify(tab)
    })
  }
  function open(raw, announce = false) {
    if (raw) approve(raw)
    if (!scope) throw new Error('工作台浏览器尚未就绪')
    if (tabs.size >= 32) throw new Error('请先关闭一些网页标签')
    const tab = { id: randomUUID(), view: null, url: '', title: '', layout: null, layoutRevision: 0,
      documentRevision: 0, shareRevision: 0, navigationRequest: 0, loading: false, crashed: false, error: '', shared: null }
    tabs.set(tab.id, tab)
    try { install(tab); if (raw) navigate(tab, raw) }
    catch (error) { close(tab.id, false); throw error }
    if (announce) send({ type: 'open', tab: state(tab) })
    return tab
  }
  function close(id, announce = true) {
    const tab = tabs.get(id)
    if (!tab) return
    tabs.delete(id)
    host.cancelTab(id)
    const window = getWindow()
    if (window) removeBrowserTab(window, tab)
    if (announce) send({ type: 'close', id })
    host.publish()
  }
  function share(tab, sessionId) {
    if (!validId(sessionId) || !site(tab.url) || tab.crashed || tab.error) throw new Error('请先打开网页和对应对话')
    revoke(tab)
    tab.shared = { sessionId, site: site(tab.url), paused: false }
    host.publish()
    notify(tab)
  }
  function reset() {
    scope = undefined
    currentConversation = undefined
    host.reset()
    for (const id of tabs.keys()) close(id)
  }
  const host = createDesktopBrowserHost({ capability, coreToken, approve, getScope: () => scope,
    getConversation: () => currentConversation, tabs, notify, navigate,
    openForAgent(url, sessionId) {
      const tab = open(url, true)
      share(tab, sessionId)
      return state(tab)
    } })

  function setScope(origin, sessionId, active) {
    if (!['mon', 'local'].includes(origin)) throw new Error('无效的工作台世界')
    const account = getAccount(origin)
    if (scope && (scope.origin !== origin || scope.account !== account)) reset()
    if (!account) throw new Error('请先登录 EDEN 账号')
    restrictedOrigins = protectedOrigins()
    scope = { origin, account }
    currentConversation = active && validId(sessionId) ? sessionId : undefined
    host.publish()
    return { available: true }
  }

  function command({ event, sender, args }) {
    const window = getWindow()
    if (!window || window.isDestroyed() || sender !== window.webContents || event.senderFrame !== sender.mainFrame
      || !isInternalUrl(event.senderFrame?.url ?? '')) throw new Error('当前窗口无法操作工作台浏览器')
    if (args.action === 'scope') return setScope(args.origin, args.sessionId, args.active)
    if (!scope || getAccount(scope.origin) !== scope.account) throw new Error('工作台账号或世界已变化')
    if (args.action === 'open') return state(open(args.url))
    const tab = tabs.get(args.id)
    if (args.action === 'close') { close(args.id); return null }
    if (!tab) throw new Error('网页标签已关闭')
    const contents = tab.view.webContents
    switch (args.action) {
      case 'layout':
        if (!Number.isSafeInteger(args.revision) || args.revision <= tab.layoutRevision) return null
        tab.layout = parseBrowserBounds(args.bounds)
        tab.layoutRevision = args.revision
        applyBrowserBounds(window, tab)
        return null
      case 'navigate': navigate(tab, args.url); break
      case 'reload':
        if (tab.url && (tab.crashed || tab.error)) navigate(tab, tab.url)
        else if (tab.url) contents.reload()
        break
      case 'stop': contents.stop(); break
      case 'back':
        if (!tab.crashed && contents.navigationHistory.canGoBack()) { tab.error = ''; contents.navigationHistory.goBack() }
        break
      case 'forward':
        if (!tab.crashed && contents.navigationHistory.canGoForward()) { tab.error = ''; contents.navigationHistory.goForward() }
        break
      case 'copy': if (tab.url) clipboard.writeText(tab.url); break
      case 'external': if (tab.url) return shell.openExternal(approve(tab.url)); break
      case 'share':
        if (args.sessionId !== currentConversation) throw new Error('当前对话已变化，请重新分享')
        share(tab, args.sessionId)
        break
      case 'takeover': revoke(tab); notify(tab); break
      case 'unshare': revoke(tab); tab.shared = null; notify(tab); break
      default: throw new Error('未知的浏览器操作')
    }
    return state(tab)
  }

  function attach(window) {
    const layoutAll = () => { for (const tab of tabs.values()) applyBrowserBounds(window, tab) }
    for (const name of ['show', 'hide', 'resize', 'move', 'minimize', 'restore']) window.on(name, layoutAll)
    window.webContents.on('did-start-navigation', (event, details, sameDocument, main) => {
      const modern = typeof details === 'object' ? details : event
      if ((main ?? modern.isMainFrame) && !(sameDocument ?? modern.isSameDocument)) reset()
    })
    window.webContents.on('render-process-gone', reset)
    window.on('closed', reset)
  }
  function accountChanged() {
    if (!scope) return
    if (getAccount(scope.origin) !== scope.account) reset()
    else { host.reset(); host.publish() }
  }
  return { attach, command, accountChanged, reset }
}

function validId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
function site(raw) { try { return new URL(raw).origin } catch { return null } }

module.exports = { createWorkbenchBrowser }
