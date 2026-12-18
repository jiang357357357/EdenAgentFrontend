import { CommandPalette } from "../../src/components/workbench/WorkbenchDialogs"
import { WorkbenchTabs } from "../../src/components/workbench/WorkbenchTabs"
import { FileTabMenu, type TabMenuTarget } from "../../src/components/workbench/FileTabMenu"
import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { WorkspaceFileView } from "../../src/components/workbench/WorkspaceFileView"
import { WorkbenchApplicationMenu } from "../../src/components/workbench/WorkbenchApplicationMenu"
import { DocumentLifecycle, DocumentScope, useLifecycleRevision } from "../../src/components/workbench/document-lifecycle"
import { buildWorkbenchCommands } from "../../src/components/workbench/workbench-commands"
import { initialWorkbench } from "../../src/components/workbench/workbench-state"
import "../../src/index.css"

const store = new DocumentLifecycle("isolated-editor")
const state = initialWorkbench()
const file = new URLSearchParams(location.search).get("file") || "report.html"
state.tabs.push({ group: "main", kind: "file", id: file, sessionId: "fixture", title: file, path: file })
state.active.main = file
const noop = () => {}

function WorkspaceEditor() {
  useLifecycleRevision(store)
  const [menu, setMenu] = useState<TabMenuTarget>()
  const [palette, setPalette] = useState(false)
  const commands = buildWorkbenchCommands({ state, store, dispatch: noop, sessionId: "fixture", onSelect: noop, onClose: noop,
    onNewChat: noop, toggleAuxiliary: noop, auxiliaryCommandTitle: "辅助栏" })
  return <main className="flex h-screen flex-col bg-card">
    <div className="flex items-center border-b border-border pl-2">
      <div className="shrink-0">
        <WorkbenchApplicationMenu commands={commands} canSave={store.entry(file).dirty} run={id => void commands.find(c => c.id === id)?.run()} />
      </div>
      <div className="min-w-0 flex-1">
        <WorkbenchTabs tabs={state.tabs} active={file} title="文件" dropGroup="main" drag={{ start: noop, end: noop, move: noop, place: noop }}
          onSelect={noop} onClose={noop} onMove={noop} onTabContextMenu={setMenu} onCloseGroup={noop}
          canCloseSaved={() => !store.entry(file).dirty} dirty={() => store.entry(file).dirty} />
      </div>
    </div>
    {menu && <FileTabMenu target={menu} commands={store.entry(menu.tabId).commands} onClose={() => setMenu(undefined)} onMore={() => setPalette(true)} />}
    {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} onError={message => { throw new Error(message) }} />}
    <DocumentScope store={store} id={file}>
      <WorkspaceFileView sessionId="fixture" path={file} title={file} />
    </DocumentScope>
  </main>
}
createRoot(document.getElementById("root")!).render(<StrictMode><WorkspaceEditor /></StrictMode>)
