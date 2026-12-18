const extensions: Record<string, [id: string, label: string]> = {
  ts: ["typescript", "TypeScript"], tsx: ["typescript", "TypeScript JSX"], mts: ["typescript", "TypeScript"],
  cts: ["typescript", "TypeScript"], js: ["javascript", "JavaScript"], jsx: ["javascript", "JavaScript JSX"],
  mjs: ["javascript", "JavaScript"], cjs: ["javascript", "JavaScript"],
  json: ["json", "JSON"], jsonc: ["json", "JSONC"], css: ["css", "CSS"], scss: ["scss", "SCSS"],
  less: ["less", "Less"], html: ["html", "HTML"], htm: ["html", "HTML"], svg: ["xml", "SVG"], xml: ["xml", "XML"],
  md: ["markdown", "Markdown"], markdown: ["markdown", "Markdown"], yml: ["yaml", "YAML"], yaml: ["yaml", "YAML"],
  py: ["python", "Python"], rs: ["rust", "Rust"], go: ["go", "Go"], rb: ["ruby", "Ruby"], php: ["php", "PHP"],
  c: ["c", "C"], h: ["cpp", "C/C++"], cpp: ["cpp", "C++"], hpp: ["cpp", "C++"], cs: ["csharp", "C#"],
  java: ["java", "Java"], kt: ["kotlin", "Kotlin"], swift: ["swift", "Swift"], sql: ["sql", "SQL"],
  sh: ["shell", "Shell"], bash: ["shell", "Shell"], zsh: ["shell", "Shell"], ps1: ["powershell", "PowerShell"],
  cmd: ["bat", "Batch"], bat: ["bat", "Batch"], ini: ["ini", "INI"], toml: ["ini", "TOML"], conf: ["ini", "配置"],
  diff: ["diff", "Diff"], patch: ["diff", "Diff"], lua: ["lua", "Lua"], log: ["plaintext", "日志"],
}

export function workspaceEditorLanguage(path: string): [id: string, label: string] {
  const name = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? ""
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return ["dockerfile", "Dockerfile"]
  return extensions[name.split(".").at(-1) ?? ""] ?? ["plaintext", "纯文本"]
}
