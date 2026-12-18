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

const fixture = `
const base = { enabled: true, available: true, sourceType: 'builtin', scope: 'system', manifest: {}, tools: [], files: ['SKILL.md'], totalBytes: 40 }
const guides = [
  { ...base, name: 'calculate_profit', description: '计算利润', scope: 'session', sourceType: 'generated', standalone: true,
    content: 'internal wrapper', codeTools: [{ name: 'calculate_profit' }], files: ['SKILL.md', 'scripts/tool-calculate_profit.mjs'] },
  { ...base, name: 'eden-workspace', displayName: '工作区操作', description: '阅读项目文件、修改代码和验证结果。', content: '# 工作区操作\\n\\n先阅读文件，再按需修改。' },
  { ...base, name: 'douyin', displayName: '抖音', description: '在抖音会话中操作作品及发送附件。', content: '抖音操作说明', available: false, scopeMismatch: 'channel', channels: ['douyin'] },
  { ...base, name: 'report', displayName: '报告导出', description: '生成项目报告。', content: '导出说明', tools: ['render_report', 'read_file'], codeTools: [{ name: 'render_report' }] },
]
export async function rpcRequest(method, params) {
  if (params.sessionId !== 'session-A') throw Error('wrong session')
  if (method === 'skill.list') {
    if (window.failSkills) throw Error('skill fixture offline')
    return guides
  }
  if (method === 'skill.read') return guides.find(item => item.name === params.name)
  if (method === 'skill.enable') {
    const item = guides.find(item => item.name === params.name)
    item.enabled = params.enabled
    return item
  }
  if (method === 'skill.catalog_status') return { error: null }
  if (method === 'tool.list') {
    if (window.failTools) throw Error('fixture offline')
    const tools = ['read_file', 'render_report'].map(name => ({ name, label: name, parameters: {}, description: name === 'read_file' ? '读取指定文件的内容。' : '导出文档。', exposure: 'deferred' }))
    if (guides[0].enabled) tools.push({ name: 'calculate_profit', source: 'custom', description: '计算利润', exposure: 'deferred' })
    return tools
  }
  throw Error(method)
}
export const useScopedRpc = () => rpcRequest
export const useWorkspaceScopeKey = id => id
export const mapToolInfoForView = item => item
`

test('skill instructions and the session tool list have independent selection, search and error states', {
  skip: !executablePath && 'Set EDEN_TEST_BROWSER for browser acceptance', timeout: 90000,
}, async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'eden-skill-page-'))
  let web, browser
  try {
    web = await createServer({ envDir: false, cacheDir, optimizeDeps: { entries: ['src/pages/skills/SkillPage.tsx'] },
      server: { host: '127.0.0.1', port: 0, strictPort: false, open: false },
      plugins: [{
        name: 'skill-directory-test', enforce: 'pre',
        resolveId(source, importer) {
          if (importer?.endsWith('SkillPage.tsx') && /\/(agent-client|use-workspace-scope-key)$/.test(source)) return '\0fixture-skills'
          if (/\/(skill-client\.ts|SkillFiles\.tsx)$/.test(importer ?? '') && /\/(rpc-transport|use-scoped-rpc)$/.test(source)) return '\0fixture-skills'
        },
        load(id) { if (id === '\0fixture-skills') return fixture },
        configureServer(server) {
          server.middlewares.use('/skills-test', async (_, res) => {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await server.transformIndexHtml('/skills-test', '<!doctype html><html><body><div id="root" style="height:100vh"></div>' +
              '<script type="module">import {createRoot} from "react-dom/client";import {createElement} from "react";import "/src/index.css";' +
              'import {SkillPage} from "/src/pages/skills/SkillPage.tsx";createRoot(document.querySelector("#root")).render(createElement(SkillPage,{sessionId:"session-A",onBack(){}}))</script></body></html>'))
          })
        },
      }] })
    await web.listen()
    browser = await chromium.launch({ executablePath, headless: true })
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(15000)
    await page.goto('http://127.0.0.1:' + web.httpServer.address().port + '/skills-test')
    await page.getByText('先阅读文件，再按需修改。', { exact: false }).waitFor()
    await page.getByText('仅抖音会话').waitFor()
    assert.equal(await page.locator('aside').getByText('计算利润').count(), 0)
    await page.getByRole('button', { name: /calculate_profit/ }).click()
    await page.getByText('查看支持文件（1）').waitFor()
    assert.equal(await page.getByText('技能说明').count(), 0)
    await page.getByRole('button', { name: '停用工具' }).click()
    await page.getByRole('button', { name: /calculate_profit.*已停用/ }).waitFor()
    await page.getByRole('button', { name: '启用工具' }).click()
    await page.getByRole('button', { name: /calculate_profit.*按需/ }).waitFor()
    assert.equal(await page.getByText('0 个工具').count(), 0)
    await page.getByPlaceholder('搜索技能…').fill('抖音')
    await page.getByRole('button', { name: /read_file/ }).click()
    await page.getByText('调用时按会话策略校验').waitFor()
    await page.getByPlaceholder('搜索会话工具…').fill('read_file')
    await page.getByRole('button', { name: /仅抖音会话/ }).click()
    await page.getByText('抖音操作说明').waitFor()
    assert.equal(await page.getByRole('button', { name: /read_file/ }).count(), 1)
    await page.getByPlaceholder('搜索技能…').fill('报告')
    await page.getByRole('button', { name: /报告导出/ }).click()
    await page.getByText(/依赖工具\s+read_file/).waitFor()
    await page.getByText(/自带工具\s+render_report/).waitFor()
    await page.evaluate(() => { window.failTools = true; window.dispatchEvent(new Event('edenagent:skills-changed')) })
    await page.getByText(/工具目录读取失败/).waitFor()
    assert.ok(await page.getByText('导出说明').isVisible())
    await page.evaluate(() => {
      window.failTools = false
      window.failSkills = true
      window.dispatchEvent(new Event('edenagent:skills-changed'))
    })
    await page.getByText(/技能目录读取失败/).waitFor()
    await page.getByRole('button', { name: /read_file/ }).click()
    assert.ok(await page.getByText('调用时按会话策略校验').isVisible())
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await web?.close()
    await rm(cacheDir, { recursive: true, force: true })
  }
})
