import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const executablePath = [process.env.EDEN_TEST_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file => file && existsSync(file))

test('themed dialogs keep paths, edits and workbench decisions scoped to their callers', {
  skip: !executablePath && 'Set EDEN_TEST_BROWSER to run browser acceptance', timeout: 90000,
}, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'eden-action-dialog-'))
  const root = fileURLToPath(new URL('../', import.meta.url))
  let web, browser
  try {
    web = await createServer({ root, envDir: false, cacheDir: path.join(temp, 'node_modules/.vite'),
      optimizeDeps: { entries: ['tests/fixtures/action-dialog-renderer.tsx', 'tests/fixtures/confirmation-actions.tsx'] },
      server: { host: '127.0.0.1', port: 0, strictPort: false, open: false },
      plugins: [{
        name: 'dialog-fixture', enforce: 'pre',
        resolveId(source, importer) {
          if (/\/(ConnectorPage|ConnectorPermissions|ConnectorCredential|InstalledPlugins|PluginMarketKeys|PluginMarket|SkillManagement|SkillInstallDialog)\.tsx$/.test(importer ?? '') &&
            /^\.\.\/\.\.\/lib\/(agent-client|skill-client|rpc-transport|plugin-market-keys)$/.test(source)) {
            return path.resolve(root, 'tests/fixtures/confirmation-host.ts').replaceAll('\\', '/')
          }
          if (source === '../../lib/plugin-development') return '\0fixture-plugin'
          if (source === '../../lib/agent-client' && importer?.endsWith('SelfAwakeDiaryClearButton.tsx')) return '\0fixture-clear'
        },
        load(id) {
          if (id === '\0fixture-clear') return 'export const clearSelfAwakeHistory = async () => ({deleted: 3})'
          if (id === '\0fixture-plugin') return `export const usePluginDevelopment = () => ({
            drafts: async () => [{id:'draft',name:'测试',version:'1'}], versions: async () => [],
            read: async () => ({manifest:{id:'draft'},source:'已保存的内容'}),
            describe: async () => ({manifestExample:{id:'template'},sourceExample:'示例内容'})
          })`
        },
        configureServer(server) {
          server.middlewares.use('/dialog-test', async (request, response) => {
            const fixture = request.url?.endsWith('?actions') ? 'confirmation-actions' : 'action-dialog-renderer'
            response.setHeader('Content-Type', 'text/html; charset=utf-8')
            response.end(await server.transformIndexHtml('/dialog-test',
              `<!DOCTYPE html><html><head></head><body><div id="root"></div><script type="module" src="/tests/fixtures/${fixture}.tsx"></script></body></html>`))
          })
        },
      }] })
    await web.listen()
    browser = await chromium.launch({ executablePath, headless: true })
    const page = await browser.newPage({ viewport: { width: 380, height: 540 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('dialog', async dialog => { errors.push(dialog.type()); await dialog.dismiss() })
    await page.goto(`http://127.0.0.1:${web.httpServer.address().port}/dialog-test`)
    page.setDefaultTimeout(10000)
    const dialog = page.locator('dialog.action-dialog')
    const click = name => page.getByRole('button', { name, exact: true }).click()
    const closed = () => dialog.waitFor({ state: 'detached' })
    const result = () => page.locator('output').textContent()
    await click('切换工作区')
    const input = dialog.getByRole('textbox')
    assert.equal(await input.inputValue(), '/work')
    await input.fill('   ')
    assert.equal(await dialog.locator('[type=submit]').isDisabled(), true)
    await page.keyboard.press('Escape')
    await closed()
    assert.equal(await result(), '取消选择')
    await click('切换工作区')
    await input.fill(' /work/项目 A ')
    await input.press('Enter')
    await closed()
    assert.equal(await result(), '/work/项目 A')
    await click('新建项目')
    await dialog.getByLabel('工作区文件夹').fill('/tmp/example')
    assert.equal(await dialog.getByLabel('项目名称').inputValue(), 'example')
    await click('创建')
    await closed()
    assert.equal(await result(), 'example /tmp/example')

    const editor = page.locator('textarea').last()
    const drafts = page.getByLabel('选择插件草稿')
    await editor.fill('未保存的内容')
    await drafts.selectOption('draft')
    await click('取消')
    await closed()
    assert.equal(await editor.inputValue(), '未保存的内容')
    assert.equal(await drafts.inputValue(), '')
    await drafts.selectOption('draft')
    await click('放弃并替换')
    await closed()
    assert.equal(await editor.inputValue(), '已保存的内容')
    await editor.fill('草稿')
    await page.getByText('开发指南与新建示例').click()
    await click('读取当前宿主开发规范')
    await click('将完整示例填入编辑器')
    await click('放弃并替换')
    await closed()
    assert.equal(await editor.inputValue(), '示例内容')
    const backup = { format: 'eden.plugin-draft-edit.v1', manifestText: '{}', source: '备份内容' }
    await page.locator('input[type=file]').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await click('放弃并替换')
    await closed()
    assert.equal(await editor.inputValue(), '备份内容')

    await click('关闭页面')
    await click('保存并关闭')
    await dialog.getByRole('alert').waitFor()
    await click('保存并关闭')
    await closed()
    assert.equal(await result(), '已保存')
    await click('关闭页面')
    await click('放弃修改并关闭')
    await closed()
    assert.equal(await result(), '已放弃')
    await click('清空自醒历史')
    await page.keyboard.press('Escape')
    await closed()
    assert.equal(await result(), '已放弃')
    await click('清空自醒历史')
    await click('清空全部自醒历史')
    await closed()
    assert.equal(await result(), '已刷新自醒历史')
    assert.equal(await page.getByText('已清空 3 条自醒记录').count(), 1)
    assert.deepEqual(errors, [])
    await page.goto(page.url() + '?actions')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await checkPopovers(page)
    await checkConfirmations(page)
    await checkPanels(page)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await web?.close()
    assert.equal(path.dirname(temp), path.resolve(tmpdir()))
    assert.ok(path.basename(temp).startsWith('eden-action-dialog-'))
    await rm(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})

async function checkPopovers(page) {
  const theme = page.getByRole('button', { name: '主题', exact: true })
  await theme.click()
  const panel = page.getByRole('dialog', { name: '主题' })
  const select = panel.getByRole('button', { name: /整体主题/ })
  await select.click()
  const options = page.getByRole('listbox', { name: '整体主题' })
  assert.ok(await options.evaluate(node => node.matches(':popover-open') && document.activeElement === node))
  await page.keyboard.press('Escape')
  await options.waitFor({ state: 'detached' })
  assert.ok(await select.evaluate(node => document.activeElement === node))
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  assert.ok(await theme.evaluate(node => document.activeElement === node))
  const metrics = page.getByRole('button', { name: /本次自醒耗时/ })
  await metrics.click()
  const details = page.getByRole('dialog')
  assert.ok(await details.evaluate(node => {
    const box = node.getBoundingClientRect()
    return document.activeElement === node && box.top >= 0 && box.bottom <= innerHeight && box.height > 100
  }))
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'detached' })
  assert.ok(await metrics.evaluate(node => document.activeElement === node))
}

async function checkConfirmations(page) {
  const expected = []
  const dialog = page.getByRole('alertdialog')
  await page.getByText('管理市场来源', { exact: false }).click()
  await page.getByText('市场可信公钥', { exact: true }).click()
  const changes = () => page.evaluate(() => window.changes)
  for (const [scope, trigger, text, operation] of [
    ['main', '撤销配对', '测试电脑', 'device:device-2'],
    ['main', '移除权限', '测试电脑', 'member:device-2'],
    ['main', '恢复此版本', '删除当前文件', 'restore:file:4'],
    ['main', '删除凭据', '私有凭据', 'connector.credential.remove:test'],
    ['main', '撤销允许', '读取消息', 'connector.permissions.set:test:chat:false'],
    ['main', '清除全部历史授权并断开', '全部历史授权', 'connector.permissions.clear:test'],
    ['[aria-label="技能管理"]', '卸载', '技能示例', 'skill:test-skill'],
    ['.plugin-detail', '卸载', '插件示例', 'plugin:test-plugin'],
    ['main', '移除来源 测试来源', '测试来源', 'source:source'],
    ['main', '撤销信任', '清除使用此密钥的市场缓存索引', 'key:test-key'],
  ]) {
    const button = page.locator(scope).getByRole('button', { name: trigger, exact: true })
    await button.click()
    await dialog.waitFor()
    assert.ok((await dialog.textContent()).includes(text), trigger)
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '取消')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.deepEqual(await changes(), expected, 'cancel ' + trigger)
    await button.click()
    await dialog.locator('button[type=submit]').evaluate(button => { button.click(); button.click() })
    await dialog.waitFor({ state: 'detached' })
    expected.push(operation)
    assert.deepEqual(await changes(), expected, trigger)
  }
  await page.getByRole('button', { name: '允许此权限', exact: true }).click()
  assert.deepEqual(await changes(), [...expected, 'connector.permissions.set:test:files:true'])
}

async function checkPanels(page) {
  await page.setViewportSize({ width: 340, height: 320 })
  for (const name of ['安装技能', '添加连接器']) {
    const trigger = page.getByRole('button', { name, exact: true })
    await trigger.click()
    const panel = page.getByRole('dialog', { name, exact: true })
    await panel.waitFor()
    assert.ok(await panel.evaluate(node => {
      const body = node.querySelector('.panel-dialog-body')
      return node.matches(':modal') && node.offsetWidth < innerWidth && node.offsetHeight < innerHeight &&
        body.clientHeight < body.scrollHeight && body.scrollWidth <= body.clientWidth
    }))
    if (name === '添加连接器') {
      await panel.getByLabel('身份标识').fill('demo')
      await panel.getByLabel('设置 JSON').fill('[]')
      await panel.getByRole('button', { name: '添加', exact: true }).click()
      await panel.getByRole('alert').waitFor()
    }
    await page.mouse.click(2, 2)
    assert.ok(await panel.isVisible())
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    assert.ok(await trigger.evaluate(button => document.activeElement === button))
  }
}
