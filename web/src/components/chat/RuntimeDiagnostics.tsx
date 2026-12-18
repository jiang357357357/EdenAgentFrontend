import { PanelDialog } from '../feedback/PanelDialog'
import { useState } from 'react'
import { Activity, ChevronRight } from 'lucide-react'
import { OperationPanel } from './OperationPanel'
import { McpPanel } from './McpPanel'
import { useRuntimeOrigin } from '../../lib/use-runtime-origin'
import type { Session } from '../../types'

type DiagnosticSession = Pick<Session, 'id' | 'title'>
export function RuntimeDiagnostics({ sessions, activeSessionId }: { sessions: DiagnosticSession[]; activeSessionId?: string }) {
  const [open, setOpen] = useState(false)
  const origin = useRuntimeOrigin()
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label="打开运行诊断" aria-haspopup="dialog"
      title="查看会话同步、工具执行和外部工具连接记录" className="settings-row">
      <span><Activity />运行诊断</span><ChevronRight />
    </button>
    {open && <DiagnosticsDialog key={origin} sessions={sessions} initialSessionId={activeSessionId} onClose={() => setOpen(false)} />}
  </>
}

function DiagnosticsDialog({ sessions, initialSessionId, onClose }: { sessions: DiagnosticSession[]; initialSessionId?: string; onClose: () => void }) {
  const [selected, setSelected] = useState(initialSessionId ?? sessions[0]?.id ?? '')
  const sessionId = sessions.some(item => item.id === selected) ? selected : sessions[0]?.id ?? ''
  return <PanelDialog title="运行诊断" icon={Activity} onClose={onClose}>
    {sessions.length ? <>
      <label className="mb-4 flex items-center gap-3 text-sm">查看会话
        <select value={sessionId} onChange={event => setSelected(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-bg px-3 py-2">
          {sessions.map(session => <option key={session.id} value={session.id}>{session.title || '未命名会话'}</option>)}
        </select>
      </label>
      <div key={sessionId} className="space-y-4">
        <OperationPanel sessionId={sessionId} />
        <McpPanel sessionId={sessionId} />
      </div>
    </> : <p className="py-8 text-center text-sm text-text-muted">当前没有可查看的会话。</p>}
  </PanelDialog>
}
