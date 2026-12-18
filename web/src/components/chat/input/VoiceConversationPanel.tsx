import { Captions, ChevronDown, Mic, MicOff, Phone } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { CoreAssistant } from '../../../lib/auth'
import type { RealtimeSTTStatus } from '../../../lib/realtime-stt'
import type { VoiceCallPhase } from './hooks/useRealtimeVoiceInput'
import type { useVoiceCallView } from './hooks/useVoiceCallView'
import type { VoiceCallCaption } from './voice-call-captions'
import { VoiceCallPortrait, VoiceCallScene } from './VoiceCallPortrait'
import './voice-conversation.css'

interface VoiceConversationPanelProps {
  actorName: string
  assistant?: CoreAssistant | null
  view: Pick<ReturnType<typeof useVoiceCallView>, 'scene' | 'sceneKey' | 'onFailure' | 'captions' | 'toggleCaptions'>
  callPhase: VoiceCallPhase
  elapsedLabel: string
  error: string
  outputActive: boolean
  replyPlaying: boolean
  captions: { history: readonly VoiceCallCaption[]; current: VoiceCallCaption | undefined }
  level: number
  onHangUp(): void
  onMinimize(): void
  onMute(): void
  onUnmute(): void
  onRedial(): void
  redialUnavailable?: string
  ended?: boolean
  muted: boolean
  status: RealtimeSTTStatus
  waiting: boolean
}

const waveform = [5, 11, 18, 9, 15, 23, 13, 7, 17, 11, 5].map((height, i) =>
  <i key={i} style={{ height, animationDelay: `-${i * 147}ms`, animationDuration: `${290 + i % 4 * 114}ms` }} />)

function callActivity({ error, ended, callPhase, muted, status, waiting, outputActive, replyPlaying }: VoiceConversationPanelProps) {
  if (ended) return '通话结束'
  if (error) return callPhase === 'unanswered' ? '未接通' : '通话中断'
  if (callPhase === 'dialing') return '等待接听'
  if (callPhase === 'opening' || replyPlaying) return '正在说话'
  if (status === 'transcribing') return '正在转写'
  if (waiting || outputActive) return '等待回复'
  if (muted) return '麦克风已静音'
  return status === 'recording' ? '正在聆听' : '连接语音识别'
}

function CallActions({ call }: { call: VoiceConversationPanelProps }) {
  const { view } = call
  const dialing = call.callPhase === 'dialing'
  const finished = Boolean(call.ended || call.error)
  return <footer className="voice-call-actions" aria-label="通话控制">
    {!finished && <button type="button" onClick={call.muted ? call.onUnmute : call.onMute} aria-pressed={call.muted}
      disabled={dialing || call.callPhase === 'opening' || call.status === 'transcribing'}>
      <span>{call.muted ? <MicOff /> : <Mic />}</span>{call.muted ? '取消静音' : '静音'}
    </button>}
    {finished ? <button type="button" key="redial" className="voice-call-redial" onClick={call.onRedial}
      disabled={Boolean(call.redialUnavailable)} title={call.redialUnavailable}>
      <span><Phone /></span>重新拨打
    </button> : <button type="button" key="hangup" className="voice-call-hangup" onClick={call.onHangUp}>
      <span><Phone /></span>{dialing ? '取消' : '挂断'}
    </button>}
    {!finished && <button type="button" className="voice-call-cc" aria-pressed={view.captions}
      title={view.captions ? '关闭字幕' : '开启字幕'} onClick={view.toggleCaptions} disabled={dialing}>
      <span><Captions /></span>字幕
    </button>}
  </footer>
}

export function VoiceConversationPanel(call: VoiceConversationPanelProps) {
  const { actorName, assistant, captions, callPhase, status, error, elapsedLabel, muted, level, ended } = call
  const dialog = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const nameId = useId()
  const { view } = call
  const dialing = callPhase === 'dialing', finished = Boolean(error || ended)
  const speaking = !finished && (callPhase === 'opening' || call.replyPlaying)
  const micLive = !finished && !muted && !speaking && status === 'recording'
  const current = view.captions && !dialing && !finished ? captions.current : undefined
  const state = ended ? 'ended' : error ? 'failed' : dialing ? 'dialing' : 'connected'
  const activity = callActivity(call)
  const back = finished ? '返回会话' : '收起通话'
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  useLayoutEffect(() => {
    const box = scroll.current
    if (box) box.scrollTop = current?.id === 'microphone' ? box.scrollHeight : 0
  }, [current?.id, current?.text, view.sceneKey, Boolean(view.scene), error])

  return <dialog ref={dialog} className="voice-call-dialog desktop-no-drag" aria-labelledby={nameId}
    data-view={view.scene ? 'memory-lobby' : 'portrait'} data-state={state} data-speaking={speaking}
    style={{ '--call-level': micLive ? Math.max(0, Math.min(1, level)) : 0 } as CSSProperties}
    onCancel={event => { event.preventDefault(); call.onMinimize() }}>
    {view.scene ? <VoiceCallScene key={view.sceneKey} asset={view.scene} onFailure={view.onFailure} />
      : <VoiceCallPortrait assistant={assistant} name={actorName} />}
    <header className="voice-call-header">
      <button type="button" className="voice-call-minimize" title={back} aria-label={back} onClick={call.onMinimize}>
        <ChevronDown size={23} />
      </button>
      <div className="voice-call-person">
        <h2 id={nameId} title={actorName}>{actorName}</h2>
        <div className="voice-call-status">
          {!error && <><i aria-hidden="true" />{dialing ? '正在呼叫' : <time aria-label={ended ? '通话时长' : '已接通'}>{elapsedLabel}</time>}</>}
          {muted && !finished && <span><MicOff size={14} />已静音</span>}
        </div>
      </div>
    </header>
    <section className="voice-call-dialogue" aria-label="通话字幕">
      <div className="voice-call-stage" ref={scroll}>
        {!view.scene && current && captions.history.length > 0 && <ol aria-label="最近字幕">
          {captions.history.map(line => <li key={line.id}><b>{line.speaker}</b><span>{line.text}</span></li>)}
        </ol>}
        <div className="voice-call-activity" role="status">
          {!finished && <span className="voice-call-wave" aria-hidden="true" data-mode={speaking ? 'speaker' : micLive ? 'mic' : 'idle'}>{waveform}</span>}
          {activity}
        </div>
        {error && <p role="alert" className="voice-call-error">{error}</p>}
        {finished && call.redialUnavailable && <p>{call.redialUnavailable}</p>}
        {current && <p className="voice-call-caption" key={current.id} aria-live="polite">
          {current.speaker !== actorName && <b>{current.speaker}　</b>}{current.text}
        </p>}
      </div>
    </section>
    <CallActions call={call} />
  </dialog>
}
