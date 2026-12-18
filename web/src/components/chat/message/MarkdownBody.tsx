import { memo, useContext, useMemo } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly"
import { splitActionLines } from "../../../lib/message-actions"
import { cn } from "../../../lib/utils"
import { BrowserLinkContext } from "../../workbench/workbench-browser"
import { ChatFileContext, ChatFileLink } from "./ChatFileLink"
import { remarkChatFiles } from "./chat-file-paths"

const remarkPlugins = [remarkGfm, remarkCjkFriendly]
const chatPlugins = [...remarkPlugins, remarkChatFiles]
const MarkdownChunk = memo(function MarkdownChunk({ content, components, files }: { content: string; components: Components; files: boolean }) {
  return <ReactMarkdown remarkPlugins={files ? chatPlugins : remarkPlugins} components={components}>{content}</ReactMarkdown>
})

export interface MarkdownBodyProps {
  content: string
  workspaceLinks?: boolean
  imageClassName?: string
  paragraphClassName?: string
  separateActionLines?: boolean
  actionParagraphClassName?: string
  resolveImage?: (source: string) => string | undefined
}

function MarkdownBodyView({
  content,
  workspaceLinks = false,
  imageClassName = "my-2 max-w-full rounded-lg border border-border object-contain",
  paragraphClassName,
  separateActionLines = false,
  actionParagraphClassName = "my-[1.2vh] italic text-text/60",
  resolveImage,
}: MarkdownBodyProps) {
  const openBrowserMenu = useContext(BrowserLinkContext)
  const fileActions = useContext(ChatFileContext)
  // Component functions are element types. Recreating them on each delta
  // remounts every paragraph/image even when the chunk key stays unchanged.
  const components = useMemo<Components>(() => ({
        img: ({ src = "", alt = "" }) => {
          const image = resolveImage ? resolveImage(src) : src
          return image ? <img src={image} alt={alt} className={imageClassName} draggable={false} />
            : <span>{alt || "[图片]"}</span>
        },
        a: ({ children, href, node }) => {
          const path = node?.properties['data-eden-path']
          if (typeof path === 'string') return <ChatFileLink path={path}>{children}</ChatFileLink>
          return (
          <a href={href} target="_blank" rel="noopener noreferrer" onContextMenu={event => {
            if (!openBrowserMenu || !href || !/^https?:\/\//i.test(href)) return
            event.preventDefault()
            openBrowserMenu(href, event.clientX, event.clientY)
          }}>
            {children}
          </a>
          )
        },
        p: ({ children }) => <p className={cn("indent-[2em]", paragraphClassName)}>{children}</p>,
        em: ({ children }) => <em className="italic text-accent/85">{children}</em>,
        hr: () => (
          <hr
            className="my-[2.6vh] h-[3px] border-0 bg-gradient-to-r from-text/20 via-text/65 to-text/20"
            style={{
              clipPath:
                "polygon(0 38%, 38% 30%, 50% 0, 62% 30%, 100% 38%, 100% 62%, 62% 70%, 50% 100%, 38% 70%, 0 62%)",
            }}
          />
        ),
        table: ({ children }) => (
          <div className="markdown-table my-[1.6vh] w-full overflow-x-auto rounded-[1.1vh]">
            <table className="w-full min-w-max text-left text-[0.96em]">{children}</table>
          </div>
        ),
        pre: ({ children }) => (
          <pre className="my-[1.6vh] max-w-full overflow-x-auto rounded-[1.1vh] !bg-code p-[1.5vh] font-mono text-[0.88em] leading-[1.55] !text-text [&>code]:rounded-none [&>code]:!bg-transparent [&>code]:p-0 [&>code]:text-inherit">
            {children}
          </pre>
        ),
        code: ({ children, className }) => {
          const inline = !className
          return inline ? (
            <code className="indent-0 whitespace-pre-wrap break-words rounded-[0.45vh] border border-accent/15 bg-accent/[0.055] px-[0.55vh] py-[0.16vh] font-mono text-[0.9em] text-text shadow-[inset_0_1px_0_color-mix(in_srgb,var(--color-highlight)_18%,transparent)] before:content-none after:content-none [box-decoration-break:clone] [overflow-wrap:anywhere]">
              {children}
            </code>
          ) : (
            <code className={className}>{children}</code>
          )
        },
  }), [imageClassName, paragraphClassName, resolveImage, openBrowserMenu])
  const renderMarkdown = (value: string, key?: string) => <MarkdownChunk key={key} content={value} components={components} files={workspaceLinks && !!fileActions} />

  if (!separateActionLines) return renderMarkdown(content)

  return (
    <>
      {splitActionLines(content).map((chunk, index) =>
        chunk.action ? (
          <p key={`${index}-action`} className={actionParagraphClassName}>
            {chunk.content}
          </p>
        ) : (
          renderMarkdown(chunk.content, `${index}-markdown`)
        ),
      )}
    </>
  )
}

// Parsing Markdown is the dominant cost when a long chat history receives an
// unrelated parent update. All inputs are primitive values, so unchanged
// messages can safely retain their rendered Markdown subtree.
export const MarkdownBody = memo(MarkdownBodyView)
