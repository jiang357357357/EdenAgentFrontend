const { createRealmRpc } = require('../processes/realm-rpc.cjs')
const { executePageOperation } = require('./page-access.cjs')

function createDesktopBrowserHost({ capability, coreToken, approve, getScope, getConversation, tabs, notify, navigate, openForAgent }) {
  const rpc = createRealmRpc({ capability, coreToken, eventMode: 'browser' })
  const pending = new Map()
  let channel, timer

  function list() {
    return [...tabs.values()].flatMap(tab => tab.shared && !tab.shared.paused ? [{
      tabId: tab.id, sessionId: tab.shared.sessionId, site: tab.shared.site, url: tab.url, title: tab.title.slice(0, 500),
      revision: tab.shareRevision,
    }] : [])
  }

  function updateReady(current, shares) {
    const previous = current.shares
    current.shares = shares
    for (const id of new Set([...previous.keys(), ...shares.keys()])) {
      const tab = tabs.get(id)
      if (tab && previous.get(id) !== shares.get(id)) notify(tab)
    }
  }

  function sharedReady(tab) {
    return channel?.shares.get(tab.id) === tab.shareRevision
  }

  function publish() {
    const scope = getScope()
    if (!scope) return
    if (!channel) {
      if (!getConversation() && !list().length) return
      const listener = rpc.subscribe(scope.origin, event => receive(scope.origin, event))
      channel = { origin: scope.origin, listener, published: undefined, update: undefined, epoch: 0, shares: new Map() }
    }
    if (timer || channel.update) return
    const current = channel
    timer = setTimeout(() => {
      timer = undefined
      void sync(current).then(changed => {
        if (changed && current === channel) publish()
      }, () => {
        if (current !== channel || timer) return
        timer = setTimeout(() => { timer = undefined; publish() }, 3000)
        timer.unref?.()
      })
    }, 0)
    timer.unref?.()
  }

  async function sync(current) {
    while (current.update) await current.update
    if (current !== channel) throw new Error('工作台浏览器连接已切换')
    const inventory = { sessionId: getConversation() ?? null, tabs: list() }
    const serialized = JSON.stringify(inventory)
    if (serialized === current.published) return false
    const epoch = current.epoch
    const update = rpc(current.origin, 'browser.host.update', inventory).then(result => {
      if (current !== channel || epoch !== current.epoch || !result?.accepted || !Array.isArray(result.shared)) {
        throw new Error('工作台浏览器共享尚未同步')
      }
      current.published = serialized
      const accepted = new Set(result.shared)
      updateReady(current, new Map(inventory.tabs.filter(tab => accepted.has(tab.tabId)).map(tab => [tab.tabId, tab.revision])))
    })
    current.update = update
    try {
      await update
      return true
    } finally { current.update = undefined }
  }

  function receive(origin, event) {
    if (channel?.origin !== origin) return
    if (event.type === 'disconnected') {
      for (const controller of pending.values()) controller.abort()
      channel.published = undefined
      channel.epoch++
      updateReady(channel, new Map())
      if (!channel.update) publish()
      return
    }
    if (event.type === 'browser.host.cancel') {
      pending.get(event.params?.requestId)?.abort()
      return
    }
    if (event.type === 'browser.host.request') void handle(channel, event.params)
  }

  async function handle(current, request) {
    const { requestId, sessionId, operation, revision } = request ?? {}
    if (typeof requestId !== 'string' || pending.has(requestId)) return
    const controller = new AbortController()
    controller.tabId = operation?.tabId
    pending.set(requestId, controller)
    let result
    try {
      if (controller.tabId && [...pending.values()].some(value => value !== controller && value.tabId === controller.tabId)) {
        throw new Error('该标签仍在结束上一项浏览器操作')
      }
      result = await execute(sessionId, operation, revision, controller.signal)
      if (operation?.kind === 'open') await sync(current)
    }
    catch (error) { result = { kind: 'error', message: error instanceof Error ? error.message.slice(0, 500) : '网页操作失败' } }
    finally { pending.delete(requestId) }
    if (current !== channel || controller.signal.aborted) return
    try { await rpc(current.origin, 'browser.host.reply', { requestId, result }) }
    catch { /* The server deadline or connection close always settles its request. */ }
  }

  async function execute(sessionId, operation, revision, signal) {
    signal.throwIfAborted()
    if (operation?.kind === 'open') {
      if (getConversation() !== sessionId) throw new Error('对话已切换，请返回该对话后再打开网页')
      const tab = openForAgent(approve(operation.url), sessionId)
      return { kind: 'ok', tabId: tab.id }
    }
    const tab = tabs.get(operation?.tabId)
    const access = tab?.shared
    function assertShare() {
      signal.throwIfAborted()
      if (!tab || !access || access !== tab.shared || access.paused || access.sessionId !== sessionId
        || revision !== tab.shareRevision || tabs.get(tab.id) !== tab || tab.crashed || tab.error) {
        throw new Error('当前网页已取消共享或无法访问')
      }
    }
    function assertAccess() {
      assertShare()
      if (site(tab.view.webContents.getURL()) !== access.site) throw new Error('网页仍在加载，或已切换到其他站点')
    }
    assertShare()
    if (tab.loading && (operation.kind === 'snapshot' || operation.kind === 'screenshot')) {
      await waitForPage(tab.view.webContents, signal)
    }
    assertAccess()
    if (operation.kind === 'navigate') {
      const address = approve(operation.url)
      if (new URL(address).origin !== access.site) throw new Error('请在工作台打开新站点并重新共享')
      navigate(tab, address)
      return { kind: 'ok' }
    }
    return executePageOperation(tab, operation, assertAccess)
  }

  function cancelTab(id) {
    for (const controller of pending.values()) if (controller.tabId === id) controller.abort()
  }
  function reset() {
    clearTimeout(timer)
    timer = undefined
    const existing = channel
    channel = undefined
    if (existing) { existing.listener(); rpc.invalidate(existing.origin); updateReady(existing, new Map()) }
    for (const controller of pending.values()) controller.abort()
  }
  return { publish, cancelTab, reset, sharedReady }
}

function site(raw) { try { return new URL(raw).origin } catch { return null } }

function waitForPage(contents, signal) {
  signal.throwIfAborted()
  if (!contents.isLoadingMainFrame()) return
  return new Promise((resolve, reject) => {
    const ready = () => finish(resolve)
    const abort = () => finish(() => reject(new Error('浏览器操作已取消')))
    const closed = () => finish(() => reject(new Error('网页标签已关闭')))
    const timer = setTimeout(ready, 8000)
    const finish = complete => {
      clearTimeout(timer)
      contents.removeListener('did-stop-loading', ready)
      contents.removeListener('destroyed', closed)
      signal.removeEventListener('abort', abort)
      complete()
    }
    contents.once('did-stop-loading', ready)
    contents.once('destroyed', closed)
    signal.addEventListener('abort', abort, { once: true })
  })
}

module.exports = { createDesktopBrowserHost }
