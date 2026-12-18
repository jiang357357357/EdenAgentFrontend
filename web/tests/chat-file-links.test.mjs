import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => vite.close())
const { MarkdownBody } = await vite.ssrLoadModule('/src/components/chat/message/MarkdownBody.tsx')
const { ChatFileContext } = await vite.ssrLoadModule('/src/components/chat/message/ChatFileLink.tsx')
const render = (content, workspaceLinks = true) => renderToStaticMarkup(createElement(ChatFileContext.Provider,
  { value: {} }, createElement(MarkdownBody, { content, workspaceLinks, separateActionLines: true })))
const paths = text => [...render(text).matchAll(/data-file-path="([^"]+)"/g)].map(match => match[1])

test('local Markdown links keep labels and Unicode, including Windows paths, spaces and URI escaping', () => {
  const input = String.raw`[下载固件](E:\工作区\build\固件.zip)`
  const html = render(input)
  assert.match(html, /<button[^>]+title="E:\\工作区\\build\\固件.zip"/)
  assert.match(html, /下载固件/)
  assert.doesNotMatch(html, /<a /)
  assert.deepEqual(paths('[报告](<./输出/本周 报告.md>)'), ['./输出/本周 报告.md'])
  assert.deepEqual(paths('[报告](./输出/本周 报告.md)'), ['./输出/本周 报告.md'])
  assert.deepEqual(paths('[报告](E:\\项目(2)\\本周 报告.md)'), ['E:\\项目(2)\\本周 报告.md'])
  assert.deepEqual(paths('[忽略文件](E:\\项目\\.gitignore)'), ['E:\\项目\\.gitignore'])
  assert.deepEqual(paths('[日志](file:///E:/build/test%20run.log)'), ['E:/build/test run.log'])
  assert.deepEqual(paths('[目录](./build/) [源码](/E:/src/index.ts#L22)'), ['./build/', 'E:/src/index.ts'])
})

test('literal paths and single inline-code paths are recognized without changing fenced code or prose', () => {
  assert.deepEqual(paths(String.raw`日志：E:\项目\build\log.txt，目录 ./build/。`), [String.raw`E:\项目\build\log.txt`, './build/'])
  assert.deepEqual(paths('`src/index.ts` 和 `dist/my file.zip`'), ['src/index.ts', 'dist/my file.zip'])
  assert.deepEqual(paths('“E:/我的 项目/固件.zip” 和 /tmp/结果.txt'), ['E:/我的 项目/固件.zip', '/tmp/结果.txt'])
  assert.deepEqual(paths('请看E:\\开发 目录\\my file.zip 和 ./输出/本周 报告.md。'), ['E:\\开发 目录\\my file.zip', './输出/本周 报告.md'])
  assert.deepEqual(paths('E:\\build 和 ./输出/log.txt'), ['E:\\build', './输出/log.txt'])
  assert.deepEqual(paths('```\nE:/build/start.cmd\n./demo.txt\n```'), [])
  assert.deepEqual(paths('`npm run build` 和 1/2 或 A/B、`I/O`、`1/2`、`2026/12/16`'), [])
})

test('web navigation, images, anchors and other Markdown contexts retain their normal behavior', () => {
  const html = render('[官网](https://example.invalid/path.zip) ![图](./fig.png) [目录](#here)')
  assert.match(html, /href="https:\/\/example.invalid\/path.zip"/)
  assert.match(html, /<img[^>]+src=".\/fig.png"/)
  assert.doesNotMatch(html, /data-file-path/)
  assert.doesNotMatch(render('[链接](file:///C:/example.md)', false), /data-file-path/)
  for (const path of ['javascript:alert(1)', 'data:text/plain,abc', 'file://server/share/file.txt', '//host/file.zip', 'mailto:x@y.z', 'C:/notes.md:ads']) {
    assert.deepEqual(paths('[无效](' + path + ')'), [])
  }
})
