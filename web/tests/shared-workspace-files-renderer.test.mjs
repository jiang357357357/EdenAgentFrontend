import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const executablePath = [process.env.EDEN_TEST_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file => file && existsSync(file))

const api = `
const root = 'E:/团队资料'
let workspace = 'E:/我的项目'
export async function getWorkspace() {
  return { name: workspace.split('/').at(-1), path: workspace, defaultPath: 'E:/默认目录',
    kind: workspace === 'E:/默认目录' ? 'managed' : 'external', status: 'ready' }
}
export async function switchWorkspace(id, path) {
  if (id !== 'session-A') throw Error('wrong session')
  workspace = path
  return { auditSessionId: id, createdAuditSession: false }
}
export const useDefaultWorkspace = id => switchWorkspace(id, 'E:/默认目录')
export const createWorkspaceSession = async () => ({ id: 'session-A' })
export async function listWorkspaceDirectory() {
  return { root: workspace, entries: [{ type: 'file', path: '工作区.txt', name: '工作区.txt' }] }
}
export const rpcRequestForOrigin = (_, method, params) => rpcRequest(method, params)
export async function rpcRequest(method, params) {
  if (params.sessionId !== 'session-A') throw Error('wrong session')
  window.calls.push([method, params])
  if (method === 'sharedWorkspace.directory.read') return { path: root, revision: 'r1', status: 'ready' }
  if (method === 'sharedWorkspace.posture.read') return { mode: 'lan', revision: 'p1' }
  if (method === 'sharedWorkspace.status') return { root, available: true, bound: !window.unbound, spaceId: 'space-A',
    state: 'offline', lastSync: 1, paused: false, pending: 0, conflicts: 0 }
  if (params.expectedWorkspacePath !== root) throw Error('wrong library')
  if (method === 'sharedWorkspace.files') return { files: [
    { fileId: 'a', path: '项目文档/迭代计划.md' }, { fileId: 'b', path: '项目文档/会议纪要.md' },
    { fileId: 'c', path: '设计素材/图标.png' }, { fileId: 'd', path: '使用说明.txt' },
    { fileId: 'e', path: '已移除.txt', deleted: true },
  ] }
  if (method === 'sharedWorkspace.fileView' && params.spaceId === 'space-A' && params.fileId === 'a' &&
      params.relativePath === '项目文档/迭代计划.md' && params.directoryRevision === 'r1') {
    return { root, path: root + '/' + params.relativePath, kind: params.preview ? 'text' : 'location',
      content: params.preview ? '# 迭代计划\\n\\n## 本周安排\\n\\n- 核对交互稿和演示素材\\n- 整理测试反馈\\n- 更新使用说明' : '', truncated: false }
  }
  throw Error(method)
}
`
const html = `<!doctype html><html lang="zh-CN"><body class="bg-bg text-text"><div id="root" class="chat-workspace theme-page" style="position:fixed;inset:0"></div>
<script type="module">
  import { createRoot } from "react-dom/client"
  import { createElement, useReducer, useState } from "react"
  import "/src/index.css"
  import "/src/workbench.css"
  import { Workbench } from "/src/components/workbench/Workbench.tsx"
  import { ActivityRail, Sidebar } from "/src/components/layout/Sidebar.tsx"
  import { initialWorkbench, workbenchReducer } from "/src/components/workbench/workbench-state.ts"
  localStorage.setItem('agent.runtime_origin', 'mon')
  window.calls = []
  function Fixture() {
    const [sessionId, selectSession] = useState(location.search === '?draft' ? '' : 'session-A')
    const [state, dispatch] = useReducer(workbenchReducer, null, () =>
      ({ ...initialWorkbench(), sidebarOpen: false, sideEditor: {open: false, ratio: .7} }))
    return createElement(Workbench, { state, dispatch, sessionId, running: false,
      activityRail: (_, reveal) => createElement(ActivityRail, { active: 'sessions', onOpenSessions: reveal }),
      sidebar: createElement(Sidebar, { sessions: [], activeId: sessionId }),
      workspaceActions: { isProject: () => location.search === '?project', onSelect: selectSession, onChanged: id => { window.changed = id } },
      onSelect: id => dispatch({type:'select', id}), onNewChat() {}, onOpenPlugin() {},
      onOpenFile: entry => { window.opened = entry }, onOpenSharedWorkspace: scope => { window.managed = scope } })
  }
  createRoot(document.getElementById('root')).render(createElement(Fixture))
</script></body></html>`

test('right file panel shares navigation with read-only library previews and keeps the two roots separate', {
  skip: !executablePath && 'Set EDEN_TEST_BROWSER for browser acceptance', timeout: 100000,
}, async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'eden-shared-files-'))
  let web, browser, page
  const errors = []
  try {
    web = await createServer({ envDir: false, cacheDir: path.join(cacheDir, 'node_modules/.vite'), optimizeDeps: { entries: ['src/components/workbench/Workbench.tsx'] },
      server: { host: '127.0.0.1', port: 0, strictPort: false, open: false },
      plugins: [{
        name: 'shared-files-test', enforce: 'pre',
        resolveId(source, importer) {
          if (importer?.endsWith('/shared-workspace-client.ts') && source.endsWith('/rpc-transport')) return '\0fixture-files'
          if (/\/(WorkspaceExplorer|WorkspaceFileTree)\.tsx$/.test(importer ?? '') && source.endsWith('/agent-client')) return '\0fixture-files'
        },
        load(id) { if (id === '\0fixture-files') return api },
        configureServer(server) {
          server.middlewares.use('/files-test', async (_, res) => {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await server.transformIndexHtml('/files-test', html))
          })
        },
      }] })
    await web.listen()
    browser = await chromium.launch({ executablePath, headless: true })
    page = await browser.newPage({ viewport: { width: 1100, height: 620 } })
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(15000)
    const url = 'http://127.0.0.1:' + web.httpServer.address().port + '/files-test'
    await page.goto(url, { timeout: 60000 })
    const button = name => page.getByRole('button', { name, exact: true })
    const tab = name => page.getByRole('tab', { name, exact: true })
    const item = name => page.getByRole('menuitem', { name, exact: true })
    const rail = page.getByRole('navigation', { name: '主导航' })
    await rail.waitFor()
    assert.equal(await rail.getByRole('button', { name: '文件', exact: true }).count(), 0)
    await rail.getByRole('button', { name: '会话', exact: true }).click()
    await page.getByLabel('搜索会话').waitFor()
    await button('切换侧边栏').click()
    assert.equal(await page.getByRole('complementary', { name: '侧边栏' }).evaluate(node => node.offsetWidth), 0)
    await button('打开侧边面板').click()
    await button('浏览文件').click()
    await button('工作区.txt').waitFor()
    assert.equal(await page.evaluate(() => window.calls.length), 0)
    await button('我的项目').click()
    await item('切换工作区…').click()
    await page.getByLabel('服务端文件夹绝对路径').fill('E:/新目录')
    await button('确定').click()
    await button('新目录').click()
    assert.equal(await page.evaluate(() => window.changed), 'session-A')
    await item('回到默认工作区').click()
    await button('默认目录').waitFor()
    await page.getByRole('searchbox', { name: '筛选文件' }).fill('工作')
    await tab('工作区文件').press('ArrowRight')
    await button('项目文档').waitFor()
    assert.equal(await button('已移除.txt').count(), 0)
    await page.getByText('离线', { exact: true }).waitFor()
    const filter = page.getByRole('searchbox', { name: '搜索共享文件' })
    await filter.fill('计划')
    assert.equal(await button('会议纪要.md').count(), 0)
    const file = button('迭代计划.md')
    await file.click()
    await page.getByRole('heading', { name: '迭代计划' }).waitFor()
    await button('查看源码').click()
    await page.locator('pre').getByText('# 迭代计划', { exact: false }).waitFor()
    await button('查看预览').click()
    await filter.fill('')
    await button('会议纪要.md').waitFor()
    await file.click({ button: 'right' })
    assert.equal(await item('在资源管理器中显示').count(), 0)
    await item('打开文件').click()
    await page.evaluate(() => {
      window.edenAgentDesktop = { invoke: async (cmd, args) => { window.calls.push([cmd, args]); return true } }
    })
    await file.click({ button: 'right' })
    await item('在资源管理器中显示').click()
    await file.click({ button: 'right' })
    await item('复制路径').click()
    await page.getByText('已复制路径').waitFor()
    const root = 'E:/团队资料', filename = root + '/项目文档/迭代计划.md'
    assert.deepEqual(await page.evaluate(() => window.calls.filter(([cmd]) => ['show_workspace_item', 'write_clipboard_text'].includes(cmd))),
      [['show_workspace_item', { root, path: filename, type: 'file' }], ['write_clipboard_text', { text: filename }]])
    await button('打开共享资料库管理').click()
    assert.deepEqual(await page.evaluate(() => window.managed), { directoryPath: root, sessionId: 'session-A' })
    await tab('工作区文件').click()
    assert.equal(await page.getByRole('searchbox', { name: '筛选文件' }).inputValue(), '工作')
    await button('工作区.txt').click()
    assert.equal(await page.evaluate(() => window.opened.path), '工作区.txt')
    await button('默认目录').click()
    await item('在系统文件管理器中打开').click()
    assert.ok(await page.evaluate(() => window.calls.some(([cmd, args]) => cmd === 'open_workspace_directory' && args.path === 'E:/默认目录')))
    await tab('共享资料库').click()
    await file.waitFor()
    if (process.env.EDEN_FILE_SCREENSHOT) {
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations === 1).map(a => a.finished.catch(() => {}))))
      await page.screenshot({ path: process.env.EDEN_FILE_SCREENSHOT })
    }
    await page.setViewportSize({ width: 360, height: 680 })
    await file.waitFor()
    const tree = page.getByRole('complementary', { name: '共享资料库目录树' })
    assert.ok(await tree.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= innerWidth))
    await file.click()
    await page.getByRole('heading', { name: '迭代计划' }).waitFor()
    await page.setViewportSize({ width: 1100, height: 620 })
    await file.waitFor()
    await page.evaluate(() => { window.unbound = true })
    await button('刷新共享文件').click()
    await button('管理共享资料库').waitFor()
    assert.equal(await file.count(), 0)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('edenagent:shared-directory-changed', { detail: { path: 'other' } })))
    await page.getByText(/请从资料库重新打开/).waitFor()
    assert.equal(await page.getByRole('heading', { name: '迭代计划' }).count(), 0)
    await page.goto(url + '?project')
    await button('打开侧边面板').click()
    await button('浏览文件').click()
    await button('工作区.txt').waitFor()
    assert.equal(await button('我的项目').isDisabled(), true)
    await page.goto(url + '?draft')
    await button('打开侧边面板').click()
    await button('浏览文件').click()
    await button('新建会话并选择文件夹').click()
    await page.getByLabel('服务端文件夹绝对路径').fill('E:/独立目录')
    await button('确定').click()
    await button('独立目录').waitFor()
    assert.equal(await page.evaluate(() => window.changed), 'session-A')
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(errors.slice(0, 5), await page?.locator('body').innerText().catch(() => ''))
    throw error
  } finally {
    await browser?.close()
    await web?.close()
    await rm(cacheDir, { recursive: true, force: true })
  }
})
