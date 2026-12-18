/** Renderer coordinates are CSS pixels, Electron View coordinates are relative to the content view. */
function applyBrowserBounds(window, tab) {
  const layout = tab.layout
  if (!layout || window.isDestroyed() || !window.isVisible() || window.isMinimized() || tab.error || !tab.url) {
    tab.view.setVisible(false)
    return
  }
  const zoom = window.webContents.getZoomFactor()
  const { width, height } = window.getContentBounds()
  const left = Math.max(0, Math.ceil(layout.x * zoom)), top = Math.max(0, Math.ceil(layout.y * zoom))
  const right = Math.min(width, Math.floor((layout.x + layout.width) * zoom))
  const bottom = Math.min(height, Math.floor((layout.y + layout.height) * zoom))
  if (right <= left || bottom <= top) {
    tab.view.setVisible(false)
    return
  }
  tab.view.setBounds({ x: left, y: top, width: right - left, height: bottom - top })
  tab.view.setVisible(true)
}

function parseBrowserBounds(value) {
  if (value === null) return null
  if (!value || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(value[key]) && Math.abs(value[key]) <= 100_000)
    || value.width <= 0 || value.height <= 0) throw new Error('无效的浏览器视图区域')
  return value
}

module.exports = { applyBrowserBounds, parseBrowserBounds }
