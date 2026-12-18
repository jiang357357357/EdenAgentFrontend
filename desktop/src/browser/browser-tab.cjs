const { applyBrowserBounds } = require('./view-layout.cjs')

function createBrowserTab({ WebContentsView, browserSession, window, tab, approve, notify, openPopup, onNavigation }) {
  const view = new WebContentsView({ webPreferences: {
    session: browserSession, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
    webviewTag: false, devTools: false,
  } })
  tab.view = view
  const contents = view.webContents
  const current = () => tab.view === view && !contents.isDestroyed()
  const update = () => {
    if (!current()) return
    applyBrowserBounds(window, tab)
    notify(tab)
  }
  const commit = (url) => {
    if (!current()) return
    tab.url = url === 'about:blank' ? '' : url
    tab.title = contents.getTitle()
    onNavigation(tab)
    update()
  }
  const guard = (event, details) => {
    const url = typeof details === 'string' ? details : details?.url ?? event.url
    try { approve(url) }
    catch (error) { event.preventDefault(); if (current()) { tab.error = error.message; update() } }
  }
  view.setVisible(false)
  window.contentView.addChildView(view)
  contents.setWindowOpenHandler(({ url, postBody }) => {
    if (current() && !postBody) openPopup(tab, url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', guard)
  contents.on('will-redirect', (event, details, _inPlace, main) => {
    if ((typeof details === 'object' ? details.isMainFrame : main ?? event.isMainFrame) !== false) guard(event, details)
  })
  contents.on('did-start-loading', () => { if (current()) { tab.loading = true; update() } })
  contents.on('did-stop-loading', () => { if (current()) { tab.loading = false; update() } })
  contents.on('did-start-navigation', (_event, _url, _sameDocument, main) => {
    if (current() && (typeof _url === 'object' ? _url.isMainFrame : main ?? _event.isMainFrame)) tab.documentRevision++
  })
  contents.on('did-navigate', (_event, url) => commit(url))
  contents.on('did-navigate-in-page', (_event, url, main) => { if (main) commit(url) })
  contents.on('page-title-updated', (_, title) => { if (current()) { tab.title = title; update() } })
  contents.on('did-fail-load', (_event, code, _description, url, main) => {
    if (!current() || !main || code === -3) return
    tab.error = code <= -200 && code > -300 ? '网页证书验证失败' : '网页加载失败，请检查地址或网络'
    if (!tab.url && url && url !== 'about:blank') tab.url = url
    tab.loading = false
    update()
  })
  contents.on('render-process-gone', () => {
    if (!current()) return
    tab.crashed = true
    tab.loading = false
    tab.error = '网页进程已退出'
    tab.documentRevision++
    onNavigation(tab, true)
    update()
  })
  contents.on('focus', () => { if (current()) notify(tab, 'focus') })
  contents.on('before-input-event', (event, input) => {
    if (!current() || input.type !== 'keyDown' || (!input.control && !input.meta) || input.alt) return
    const keypadZoom = { NumpadAdd: 'zoom-in', NumpadSubtract: 'zoom-out', Numpad0: 'zoom-reset' }
    const shortcuts = { l: 'address', p: 'commands', w: 'close', r: 'reload', '=': 'zoom-in', '+': 'zoom-in', '-': 'zoom-out', '0': 'zoom-reset' }
    const shortcut = keypadZoom[input.code] || shortcuts[input.key.toLowerCase()]
    if (!shortcut) return
    event.preventDefault()
    notify(tab, shortcut)
  })
}

function removeBrowserTab(window, tab) {
  const view = tab.view
  tab.view = null
  if (!view) return
  if (!window.isDestroyed()) window.contentView.removeChildView(view)
  if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false })
}

module.exports = { createBrowserTab, removeBrowserTab }
