import type { Link, Parent, Root, RootContent, Text } from 'mdast'

const drive = /^[a-z]:[\\/]/i
const plainFilename = /^(?:README|LICENSE|Dockerfile|Makefile|[\w\u0080-\uffff.-]+\.(?:md|txt|log|csv|json|ya?ml|toml|ini|xml|html?|css|[cm]?[jt]sx?|py|rs|go|java|c|cpp|h|cs|sh|ps1|bat|sql|zip|7z|rar|pdf|docx?|xlsx?|pptx?|png|jpe?g|svg|webp|mp[34]|wav|bin))$/i

/** Interpret only path-shaped destinations. Web, anchor, image and unknown URI schemes keep Markdown defaults. */
export function chatFilePath(value: string, source: 'link' | 'code' | 'text') {
  let path = value.trim()
  if (!path || path.length > 4096 || path.startsWith('#') || path.startsWith('?')) return
  const fileUrl = /^file:\/\/\//i.test(path)
  if (fileUrl) path = path.slice(7)
  if (source === 'link' || fileUrl) {
    path = path.replace(/#L\d+(?:C\d+)?(?:-L?\d+)?$/i, '')
    try { path = decodeURIComponent(path) } catch { return }
  }
  path = path.replace(/^\/([a-z]:[\\/])/i, '$1')
  if (!path || /^[\\/]{2}|^\\|[\x00-\x1f\x7f<>|?*"\u202a-\u202e\u2066-\u2069]/.test(path)) return
  if (path.slice(drive.test(path) ? 2 : 0).includes(':')) return
  if (drive.test(path) || /^(?:\.{1,2}[\\/]|\/.)/.test(path)) return path
  if (source === 'link') return /[\\/]/.test(path) || /\.[^.\s]+$/.test(path) || plainFilename.test(path) ? path : undefined
  if (source === 'code' && plainFilename.test(path)) return path
  if (/^[\w\u0080-\uffff.-]+[\\/]/.test(path) && /(?:\.\w{1,12}|[\\/])$/.test(path)) return path
}

// Tokenize text nodes only, never raw Markdown, fenced code blocks or an existing link label.
const candidates = /\[([^\]\n]{1,256})\]\(((?:[^()\r\n]|\([^()\r\n]{1,128}\)){1,4096})\)|(?:^|[\s（(【，。；：、:,]|(?<=\p{Script=Han})(?=[a-z]:[\\/]))(?:["“‘']([^"”’'\r\n]+)["”’']|((?:file:\/\/\/|[a-z]:[\\/]|\/(?!\/)|\.{1,2}[\\/]|[\w.-]+[\\/])[^\s<>"'\x60，。！？；：、【】（）()[\]{}]+))/giu

// Extend an unquoted path only up to a filename, without swallowing the next distinct path.
function plainToken(raw: string, text: string, end: number) {
  const token = raw.replace(/[.,;!:]+$/, '')
  if (token !== raw || !/^(?:[a-z]:[\\/]|\.{1,2}[\\/]|\/)/i.test(raw) || /(?:\.\w+|[\\/])$/.test(raw)) return token
  const suffix = /^ (?![.\\/])(?:[^<>:"'\x60，。！？；：、【】（）()[\]{};,!\r\n]|\([^\s()]{1,32}\)){0,255}?\.\w{1,12}(?=$|[\s.,;!，。！？；：、）)\]])/.exec(text.slice(end, end + 280))
  return suffix && !/ (?:[.\\/]|[\w.-]+[\\/])/.test(suffix[0].slice(1)) ? token + suffix[0] : token
}

function linked(path: string, children: Link['children']): Link {
  return { type: 'link', url: '', children, data: { hProperties: { 'data-eden-path': path } } }
}

function splitPaths(text: Text): RootContent[] {
  let offset = 0
  const output: RootContent[] = []
  for (const match of text.value.matchAll(candidates)) {
    if (match.index < offset) continue
    // Markdown leaves links with unescaped spaces as literal text.
    const raw = match[2] ?? match[3] ?? match[4]
    const label = match[1] ?? match[3] ?? plainToken(raw, text.value, match.index + match[0].length)
    const path = match[2] ? chatFilePath(raw, 'link') : chatFilePath(label, 'text')
    if (!path) continue
    const start = match.index + (match[2] ? 0 : match[0].indexOf(raw))
    if (start > offset) output.push({ type: 'text', value: text.value.slice(offset, start) })
    output.push(linked(path, [{ type: 'text', value: label }]))
    offset = start + (match[2] ? match[0].length : label.length)
  }
  if (!offset) return [text]
  if (offset < text.value.length) output.push({ type: 'text', value: text.value.slice(offset) })
  return output
}

// CommonMark consumes the separator before punctuation in Windows names such as C:\src\.env.
function destination(node: Link, markdown: string) {
  if (!node.position || !/^[a-z]:/i.test(node.url)) return node.url
  const original = markdown.slice(node.position.start.offset, node.position.end.offset)
  const match = /\]\(\s*(?:<([a-z]:\\[^>\r\n]+)>|([a-z]:\\[^\s]+))\s*\)$/i.exec(original)
  return (match?.[1] ?? match?.[2])?.replaceAll('\\\\', '\\') ?? node.url
}

function visit(parent: Parent, markdown: string) {
  parent.children = parent.children.flatMap((node): RootContent[] => {
    if (node.type === 'link') {
      const path = chatFilePath(destination(node, markdown), 'link')
      return path ? [linked(path, node.children)] : [node]
    }
    if (node.type === 'linkReference' || node.type === 'image' || node.type === 'imageReference') return [node]
    if (node.type === 'inlineCode') {
      const path = chatFilePath(node.value, 'code')
      return path ? [linked(path, [{ type: 'text', value: node.value }])] : [node]
    }
    if (node.type === 'text') return splitPaths(node)
    if ('children' in node) visit(node, markdown)
    return [node]
  })
}

export function remarkChatFiles() {
  return (tree: Root, file: { value: unknown }) => visit(tree, String(file.value))
}
