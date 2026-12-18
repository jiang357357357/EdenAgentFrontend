const checks = [
  ["工作区访问", "已打开项目目录，目录树与当前会话一致。"],
  ["文件读写", "示例文本保存后重新读取，内容与编码一致。"],
  ["命令执行", "本地命令正常结束，输出已完整返回。"],
  ["内容检索", "按关键词搜索文件，匹配到预期的段落。"],
  ["环境配置", "工作区中的配置项已成功读取。"],
  ["扩展加载", "示例扩展已成功注册工具与菜单。"],
  ["消息同步", "测试会话的历史消息已全部加载。"],
  ["文件对比", "编辑器已标记草稿和磁盘版本的差异。"],
]
const report = `<!DOCTYPE html><html lang="zh"><head><title>工具自检报告</title><style>body{font:15px system-ui;margin:28px;color:#283b39}h1{font-size:22px;margin:0 0 6px}section{padding:14px 0;border-bottom:1px solid #dde5e2}b{background:#e7f7ef;color:#16704c;font-size:13px;float:right;padding:3px 12px;border-radius:16px}p,footer{font-size:13px;color:#607773;margin:6px 0 0}header{padding:0 0 18px;border-bottom:2px solid #327366}footer{margin-top:24px}</style></head><body><header><h1>工具自检报告</h1><p>本地工作区 · 共 8 项检查</p></header><main>${
  checks.map(([name, detail]) =>
    `<section><b>通过</b><strong>${name}</strong><p>${detail}</p></section>`
  ).join("")
}</main><footer>检查完成</footer></body></html>`
const restricted = `<html><head><meta http-equiv="refresh" content="0;url=https://example.invalid/navigation"></head>
<body><h1>静态报告</h1><script>document.body.textContent = 'ran'</script>
<a href="https://example.invalid/link">链接</a><iframe src="https://example.invalid/iframe"></iframe>
<img src="https://example.invalid/image"><div style="background:url(https://example.invalid/image)">图片</div></body></html>`
const examples: Record<string, string> = {
  "report.html": report,
  "compact.json": JSON.stringify({ list: Array.from({ length: 12 }, (_, index) => ({ index, ok: true })) }),
  "compact.ts": "function add(a:number,b:number){return a+b}function compare(x:number,y:number){if(x>y){return x}else{return y}}function find(k:number[],v:number){return k.filter(n=>n==v)}",
  "broken.json": '{"incomplete":[' + "4,".repeat(105),
  "static.htm": restricted, "example.md": "# 说明文档\n\n示例文本",
  "drawing.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><circle cx="15" cy="15" r="10"/></svg>',
  "data.json": '{"example":[1,2,3]}', "notes.txt": "第一行\n第二行",
}
const writes: { name: string; content: string; revision: string }[] = []
Object.assign(window, { writes })
export async function readWorkspaceFile(_session: string, name: string) {
  if (name === "large.html") return { name, path: name, requiresConfirmation: true, size: 2 * 1024 * 1024 }
  return { path: name, name, content: examples[name], binary: false, truncated: false, sha256: "test-revision" }
}
export async function saveWorkspaceFile(_session: string, name: string, content: string, revision: string) {
  writes.push({ name, content, revision })
  return { revision: "updated" }
}
export async function readWorkspaceFilePage(_session: string, name: string, offset: number, revision?: string) {
  if (name !== "large.html" || (offset && revision !== "part")) throw new Error("Unexpected page read")
  return { content: report, offset, nextOffset: offset ? null : report.length, revision: "part" }
}
