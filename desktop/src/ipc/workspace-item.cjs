const path = require("node:path")
const { realpath, stat } = require("node:fs/promises")

function localAbsolute(value) {
  if (typeof value !== "string" || !path.isAbsolute(value) || /^[\\/]{2}/.test(value) ||
      /[\x00-\x1f]/.test(value) || value.slice(path.parse(value).root.length).includes(":")) {
    throw new Error("无效的本地文件路径")
  }
  return path.normalize(value)
}

function inside(root, target) {
  const relative = path.relative(root, target)
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)
}

// Only directories go to openPath. Files (including shortcuts and executables) are selected, never launched.
async function showWorkspaceItem(shell, args) {
  const root = localAbsolute(args?.root)
  const target = localAbsolute(args?.path)
  if (!inside(root, target)) throw new Error("链接超出工作区")
  const [base, item] = await Promise.all([realpath(root), realpath(target)])
  if (path.relative(root, base) || path.relative(target, item) || !inside(base, item)) throw new Error("文件位置已变更，请重新打开")
  const info = await stat(item)
  if (args.type === "directory" && info.isDirectory()) {
    if (await shell.openPath(item)) throw new Error("无法打开文件夹")
  } else if (args.type === "file" && info.isFile()) {
    shell.showItemInFolder(item)
  } else throw new Error("文件类型已变更，请重新打开")
  return true
}

module.exports = { showWorkspaceItem }
