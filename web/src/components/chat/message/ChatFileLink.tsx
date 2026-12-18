import { createContext, useContext, useState, type ReactNode } from 'react'
import { FileArchive, FileText, Folder, LoaderCircle } from 'lucide-react'

export interface FileLinkActions {
  activate(path: string, button: HTMLButtonElement, menu?: { x: number; y: number }): Promise<void>
  fullPath(path: string): Promise<string>
}
export const ChatFileContext = createContext<FileLinkActions | null>(null)

export function ChatFileLink({ path, children }: { path: string; children: ReactNode }) {
  const actions = useContext(ChatFileContext)
  const [busy, setBusy] = useState(false)
  if (!actions) return <>{children}</>
  const Icon = busy ? LoaderCircle : /[\\/]$/.test(path) ? Folder : /\.(?:zip|7z|rar|tar|gz|xz)$/i.test(path) ? FileArchive : FileText
  const hint = async (button: HTMLButtonElement) => {
    if (/^(?:[a-z]:[\\/]|\/)/i.test(path)) return
    const title = await actions.fullPath(path)
    if (button.dataset.filePath === path) button.title = title
  }
  const activate = async (button: HTMLButtonElement, menu?: { x: number; y: number }) => {
    if (busy) return
    setBusy(true)
    try { await actions.activate(path, button, menu) }
    finally { setBusy(false) }
  }
  return <button type="button" title={path} data-file-path={path} aria-busy={busy}
    onPointerEnter={event => void hint(event.currentTarget)} onFocus={event => void hint(event.currentTarget)}
    onClick={event => { event.stopPropagation(); void activate(event.currentTarget) }}
    onContextMenu={event => {
      event.preventDefault()
      event.stopPropagation()
      const button = event.currentTarget, rect = button.getBoundingClientRect()
      void activate(button, { x: event.clientX || rect.left, y: event.clientY || rect.bottom })
    }}
    className="inline max-w-full cursor-pointer rounded-sm text-left indent-0 font-medium text-accent underline decoration-dotted underline-offset-4 transition-colors [overflow-wrap:anywhere] hover:bg-accent-dim hover:decoration-solid focus-visible:outline focus-visible:outline-accent aria-busy:cursor-wait">
    <Icon size="1em" aria-hidden="true" className={'mr-1 inline-block align-[-0.12em] ' + (busy ? 'animate-spin' : '')} />{children}
  </button>
}
