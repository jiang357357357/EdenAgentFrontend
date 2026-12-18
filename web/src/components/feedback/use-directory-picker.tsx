import { FolderOpen } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { selectDesktopWorkspaceDirectory } from "../../lib/desktop-window"
import { InputDialog } from "./ActionDialog"

type Request = {
  title: string
  initialValue?: string
  resolve(path?: string): void
}

/** Keep the desktop chooser and the web path field under the same caller's lifetime. */
export function useDirectoryPicker() {
  const pending = useRef<Request | null>(null)
  const selection = useRef<string>(undefined)
  const [request, setRequest] = useState<Request | null>(null)
  useEffect(() => () => {
    pending.current?.resolve()
    pending.current = null
  }, [])

  const chooseDirectory = (title: string, initialValue?: string) => {
    if (window.edenAgentDesktop) return selectDesktopWorkspaceDirectory(initialValue)
    if (pending.current) return Promise.resolve(undefined)
    return new Promise<string | undefined>(resolve => {
      selection.current = undefined
      pending.current = { title, initialValue, resolve }
      setRequest(pending.current)
    })
  }
  const finish = () => {
    pending.current?.resolve(selection.current)
    pending.current = null
    setRequest(null)
  }
  const directoryDialog = request && <InputDialog title={request.title} icon={FolderOpen}
    label="服务端文件夹绝对路径" initialValue={request.initialValue} action="确定"
    onSubmit={path => { selection.current = path }} onClose={finish} />
  return { chooseDirectory, directoryDialog }
}
