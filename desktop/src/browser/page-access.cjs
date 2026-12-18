const { randomUUID } = require('node:crypto')

// Runs in an isolated Chromium world attached to the top-level document.
function pageSnapshot(prefix) {
  const refs = new Map()
  const elements = []
  const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]'
  for (const element of document.querySelectorAll(selector)) {
    if (elements.length === 60) break
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.right <= 0
      || rect.top >= innerHeight || rect.left >= innerWidth || getComputedStyle(element).visibility !== 'visible') continue
    const ref = prefix + ':' + elements.length
    refs.set(ref, element)
    elements.push({
      ref,
      role: (element.getAttribute('role') || element.tagName.toLowerCase()).slice(0, 80),
      name: (element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText
        || element.getAttribute('placeholder') || element.getAttribute('title') || '').trim().slice(0, 180),
    })
  }
  globalThis.edenWorkbenchBrowserRefs = refs
  return { text: (document.body?.innerText || '').slice(0, 24000), elements }
}

function targetLocation(ref) {
  const element = globalThis.edenWorkbenchBrowserRefs?.get(ref)
  if (!element?.isConnected || element.matches(':disabled') || element.closest('[inert]')) return null
  const rect = element.getBoundingClientRect()
  const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right)
  const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom)
  if (right <= left || bottom <= top) return null
  const x = (left + right) / 2, y = (top + bottom) / 2
  const front = document.elementFromPoint(x, y)
  return front && (front === element || element.contains(front)) ? { x, y } : null
}

function fillElement(ref, text) {
  const element = globalThis.edenWorkbenchBrowserRefs?.get(ref)
  if (!element?.isConnected || element.matches(':disabled,[readonly]') || element.closest('[inert]')) return false
  if (element.tagName !== 'TEXTAREA' && !(element.tagName === 'INPUT' && ['text', 'email', 'search', 'url', 'tel'].includes(element.type))) return false
  const hints = [element.autocomplete, element.name, element.id, element.getAttribute('aria-label'),
    element.getAttribute('placeholder'), element.labels?.[0]?.innerText].join(' ')
  if (/password|passcode|passwd|credential|one.time|otp|cvv|cc-|密码|验证码|安全码/i.test(hints)) return false
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set
  if (!setter) return false
  setter.call(element, text)
  element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
  return true
}

async function isolatedPage(contents, assertCurrent) {
  const connection = contents.debugger
  if (!connection.isAttached()) connection.attach('1.3')
  const tree = await connection.sendCommand('Page.getFrameTree')
  assertCurrent()
  const world = await connection.sendCommand('Page.createIsolatedWorld', { frameId: tree.frameTree.frame.id, worldName: 'eden-workbench-browser' })
  assertCurrent()
  return async (script, ...args) => {
    const expression = '(' + script.toString() + ')(' + args.map(value => JSON.stringify(value)).join(',') + ')'
    assertCurrent()
    const response = await connection.sendCommand('Runtime.evaluate', { expression, contextId: world.executionContextId, returnByValue: true })
    if (response.exceptionDetails) throw new Error('页面已变化，请重新读取')
    return response.result.value
  }
}

async function executePageOperation(tab, operation, assertAccess) {
  const contents = tab.view.webContents, revision = tab.documentRevision
  const assertCurrent = () => {
    assertAccess()
    if (tab.view?.webContents !== contents || tab.documentRevision !== revision) throw new Error('页面已变化，请重新读取')
  }
  if (operation.kind === 'screenshot') {
    const image = await contents.capturePage(undefined, { stayHidden: true })
    assertCurrent()
    if (image.isEmpty()) throw new Error('网页尚未渲染，请切回该标签后重试')
    const width = image.getSize().width
    const thumbnail = width > 1280 ? image.resize({ width: 1280 }) : image
    const data = thumbnail.toJPEG(70)
    if (data.length > 950_000) throw new Error('网页截图超出大小限制')
    return { kind: 'image', data: data.toString('base64') }
  }
  const evaluate = await isolatedPage(contents, assertCurrent)
  if (operation.kind === 'snapshot') {
    const snapshot = await evaluate(pageSnapshot, revision + ':' + tab.shareRevision + ':' + randomUUID())
    assertCurrent()
    return { kind: 'snapshot', ...snapshot }
  }
  if (operation.kind === 'scroll') {
    await evaluate(pixels => window.scrollBy(0, pixels), operation.pixels)
    return { kind: 'ok' }
  }
  if (typeof operation.ref !== 'string' || !operation.ref.startsWith(revision + ':' + tab.shareRevision + ':')) {
    throw new Error('页面引用已失效，请重新读取网页')
  }
  if (operation.kind === 'fill') {
    if (!await evaluate(fillElement, operation.ref, operation.text)) throw new Error('请由用户填写该字段，或重新读取页面')
  } else if (operation.kind === 'click') {
    const point = await evaluate(targetLocation, operation.ref)
    assertCurrent()
    if (!point) throw new Error('目标已变化或不在可见区域，请重新读取网页')
    await contents.debugger.sendCommand('Input.dispatchMouseEvent', { ...point, type: 'mousePressed', button: 'left', clickCount: 1 })
    let release = point
    try { assertCurrent() } catch { release = { x: -1, y: -1 } }
    await contents.debugger.sendCommand('Input.dispatchMouseEvent', { ...release, type: 'mouseReleased', button: 'left', clickCount: 1 })
    if (release !== point) throw new Error('网页操作已取消，请重新读取页面')
  } else {
    throw new Error('未知的页面操作')
  }
  return { kind: 'ok' }
}

module.exports = { executePageOperation }
