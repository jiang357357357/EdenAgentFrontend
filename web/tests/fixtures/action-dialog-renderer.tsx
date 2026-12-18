import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { useDirectoryPicker } from "../../src/components/feedback/use-directory-picker"
import { ProjectCreateDialog } from "../../src/components/layout/ProjectCreateDialog"
import { CloseDocumentDialog } from "../../src/components/workbench/WorkbenchDialogs"
import { DocumentLifecycle } from "../../src/components/workbench/document-lifecycle"
import { PluginDevelopment } from "../../src/pages/plugins/PluginDevelopment"
import { SelfAwakeDiaryClearButton } from "../../src/pages/self-awake/SelfAwakeDiaryClearButton"
import "../../src/index.css"

const documents = new DocumentLifecycle("dialog-test")
let attempts = 0
documents.register("draft", { save: async () => { if (++attempts === 1) throw new Error("保存失败，请重试。") } })

function Fixture() {
  const { chooseDirectory, directoryDialog } = useDirectoryPicker()
  const [dialog, setDialog] = useState("")
  const [result, setResult] = useState("")
  const close = () => setDialog("")
  return <main className="p-4">
    <button onClick={async () => setResult(await chooseDirectory("切换工作区", "/work") ?? "取消选择")}>切换工作区</button>
    <button onClick={() => setDialog("project")}>新建项目</button>
    <button onClick={() => setDialog("document")}>关闭页面</button>
    <output>{result}</output>
    <SelfAwakeDiaryClearButton onCleared={async () => setResult("已刷新自醒历史")} />
    {directoryDialog}
    {dialog === "project" && <ProjectCreateDialog onCreate={async (name, path) => setResult(name + " " + path)} onClose={close} />}
    {dialog === "document" && <CloseDocumentDialog id="draft" title="草稿" store={documents} onClose={close}
      onDiscard={() => { setResult("已放弃"); close() }} onSaved={() => { setResult("已保存"); close() }} />}
    <PluginDevelopment onChanged={async () => {}} />
  </main>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
