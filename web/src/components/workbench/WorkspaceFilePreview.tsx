import { memo, useEffect, useMemo, useState } from "react"
import DOMPurify from "dompurify"
import { MarkdownBody } from "../chat/message/MarkdownBody"

export type PreviewKind = "html" | "markdown" | "svg"

export function filePreviewKind(filename: string, language: string): PreviewKind | undefined {
  if (language === "html" || language === "markdown") return language
  if (/\.svg$/i.test(filename)) return "svg"
}

const noExternalImage = () => undefined
const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"

/** Static reports only. Strip navigation as sandboxing alone permits same-frame navigation. */
function reportDocument(source: string) {
  const html = DOMPurify.sanitize(source, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ["meta", "base", "link", "script", "iframe", "object", "embed", "form", "foreignObject", "animate", "set"],
    FORBID_ATTR: ["href", "xlink:href", "action", "formaction", "ping", "srcset", "autofocus", "contenteditable", "target"],
  })
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${html}`
}

function HtmlPreview({ content }: { content: string }) {
  const source = useMemo(() => reportDocument(content), [content])
  return <iframe title="HTML 预览" sandbox="" referrerPolicy="no-referrer" srcDoc={source} />
}

export const WorkspaceFilePreview = memo(function WorkspaceFilePreview({ kind, draft }: { kind: PreviewKind; draft: string }) {
  const [content, setContent] = useState(draft)
  useEffect(() => {
    if (draft === content) return
    const timer = window.setTimeout(() => setContent(draft), 250)
    return () => window.clearTimeout(timer)
  }, [draft, content])

  if (kind === "markdown") return <div aria-label="Markdown 预览" className="workbench-markdown-preview surface-scrollbars prose max-w-none">
    <MarkdownBody content={content} resolveImage={noExternalImage} />
  </div>
  return <div className="workbench-file-preview">
    {kind === "html" ? <HtmlPreview content={content} />
      : <img alt="SVG 预览" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(content.replace(/[\ud800-\udfff]/gu, "\ufffd"))}`} />}
  </div>
})
