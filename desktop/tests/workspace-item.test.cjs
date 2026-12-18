const test = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdtempSync, realpathSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = require('node:fs')
const { createWindowCommandHandlers } = require('../src/ipc/window-command-handlers.cjs')

test('system file manager opens folders and selects files without starting them', async t => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'eden-show-item-')))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, '项目'), folder = join(root, '构建 结果'), outside = join(temp, 'other')
  mkdirSync(folder, { recursive: true }); mkdirSync(outside)
  const calls = []
  const handlers = createWindowCommandHandlers({ shell: {
    openPath: async path => { calls.push(['open', path]); return '' },
    showItemInFolder: path => calls.push(['select', path]),
  } })
  const show = (path, type) => handlers.show_workspace_item({ args: { root, path, type } })
  await show(folder, 'directory')
  const expected = [['open', folder]]
  for (const name of ['固件.zip', 'script.cmd', 'shortcut.lnk', 'output.exe', '日志.md']) {
    const file = join(folder, name)
    writeFileSync(file, 'fixture')
    await show(file, 'file')
    expected.push(['select', file])
    await assert.rejects(show(file, 'directory'), /类型已变更/)
  }
  await assert.rejects(show(outside, 'directory'), /超出/)
  await assert.rejects(show('..', 'directory'), /无效/)
  await assert.rejects(show('\\\\server\\share', 'directory'), /无效/)
  const redirected = join(root, 'jump')
  symlinkSync(outside, redirected, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(show(redirected, 'directory'), /位置已变更/)
  assert.deepEqual(calls, expected)
})
