import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useTTSSpeech } from '../../src/hooks/useTTSSpeech'
import { TextSegment } from '../../src/components/chat/message/TextSegment'
import { MobileVoiceBar } from '../../src/components/chat/message/MobileVoiceBar'
import { useTranscriptAudio } from '../../src/components/chat/message/mobile-transcript-audio'
import { DesktopPetChatBubble } from '../../src/components/desktop-pet/bubble/DesktopPetChatBubble'

window.speechFixture = { calls: [], played: [], diagnostics: [], done: false }
const state = window.speechFixture, wait = ms => new Promise(resolve => setTimeout(resolve, ms))
let currentAudio
class ControlledAudio extends EventTarget {
  paused = true; currentTime = 0; duration = 1; readyState = 0; value = ''; playback = false
  constructor(source) { super(); this.playback = Boolean(source); if (source) this.src = source }
  get src() { return this.value }
  set src(value) {
    this.value = value
    this.readyState = 0
    this.currentTime = 0
    const notify = () => {
      this.readyState = 1
      const event = new Event('loadedmetadata')
      this.onloadedmetadata?.(event)
      this.dispatchEvent(event)
    }
    if (this.playback && state.playbackMetadataDelayMs) setTimeout(notify, state.playbackMetadataDelayMs)
    else queueMicrotask(notify)
  }
  load() {}
  removeAttribute() { this.value = '' }
  async play() { currentAudio = this; this.paused = false; state.played.push(this.src); this.dispatchEvent(new Event('play')) }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')) }
}
window.Audio = ControlledAudio
let controls
function Fixture({ thinking, messages, active, showBar }) {
  controls = useTTSSpeech({ sessionId: '00000000-0000-4000-8000-000000000001', mode: 'all', isThinking: thinking,
    segments: messages, activeSegments: active, messageRevisions: [] })
  state.active = controls.activeSegmentId; state.paused = controls.paused
  if (showBar) {
    const segment = messages[0]
    return <TextSegment segment={{ type: 'text', ...segment, content: segment.text }} messageId={segment.messageId}
      isUser={false} ttsMode="all" speechClips={controls.clips} activeSpeechSegmentId={controls.activeSegmentId}
      speechPaused={controls.paused} getSpeechProgress={controls.getProgress} onToggleSpeech={controls.toggle} />
  }
  return <div>isolated speech playback</div>
}
let root = createRoot(document.getElementById('root'))
const render = (thinking, messages, active, showBar) => flushSync(() => root.render(<Fixture thinking={thinking} messages={messages} active={active} showBar={showBar} />))
const segment = (id, text, streaming = true) => ({ id: `${id}-segment`, messageId: id, configId: 1, text, state: streaming ? 'streaming' : 'done' })
const oldText = '上一条消息的第一句。还有未结束的内容'
const newText = '下一条消息的第一句。正在继续生成'
const progressBar = () => document.querySelector('input[aria-label="语音播放进度"]')
async function until(predicate, subject) {
  const deadline = Date.now() + 2000
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${subject}`)
    await wait(10)
  }
}
function endCurrentAudio() {
  const audio = currentAudio
  audio.currentTime = audio.duration
  const event = new Event('ended')
  audio.onended?.(event)
  audio.dispatchEvent(event)
}

async function checkManualSpeech() {
  delete state.playbackMetadataDelayMs
  let releaseClaim
  window.secondSpeechClaim = new Promise(resolve => { releaseClaim = resolve })
  const message = segment('manual', '手动播放的第一句话。手动播放的第二句话。', false)
  root = createRoot(document.getElementById('root'))
  render(false, [message], [], true)
  controls.toggle(message.id, message.text, message.messageId)
  await until(() => currentAudio?.src === 'fixture-audio:manual:0' && progressBar(), 'the first clip')
  const bar = progressBar()
  endCurrentAudio()
  await until(() => state.diagnostics.some(item => item.event === 'playback-claim-start' &&
    item.details.speechKey?.startsWith('manual:') && item.details.speechKey.endsWith(':tts:1')), 'the second clip to request playback')
  state.manualBetweenClips = { sameBar: progressBar() === bar, active: state.active, position: controls.getProgress(message.id)?.currentTime }
  controls.toggle(message.id, message.text, message.messageId)
  await until(() => state.paused, 'pausing during the handoff')
  releaseClaim()
  await until(() => controls.getProgress(message.id)?.duration === 2, 'the second clip to be prepared')
  state.manualWaitsPaused = state.paused && progressBar() === bar && !state.played.includes('fixture-audio:manual:1')
  controls.toggle(message.id, message.text, message.messageId)
  await until(() => currentAudio?.src === 'fixture-audio:manual:1', 'the second clip to play')
  state.manualSecondSameBar = progressBar() === bar
  endCurrentAudio()
  await until(() => !state.active && !progressBar(), 'the finished group to clear its progress')
  root.unmount()
}

async function checkMobileSpeech() {
  let audio
  const clips = [{ url: 'fixture:first', duration: 1 }, { url: 'fixture:second', duration: 1 }]
  function MobileFixture() {
    audio = useTranscriptAudio()
    return <MobileVoiceBar messageId="mobile" clipKey="mobile" clips={clips} audio={audio} />
  }
  const encodedAudio = () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/wav' } })
  let releaseSecond
  const second = new Promise(resolve => { releaseSecond = resolve })
  const originalFetch = window.fetch
  window.fetch = async url => String(url) === clips[0].url ? encodedAudio() : second
  try {
    root = createRoot(document.getElementById('root'))
    flushSync(() => root.render(<MobileFixture />))
    audio.toggle('mobile', 'mobile', clips)
    await until(() => audio.state?.status === 'playing' && currentAudio.readyState, 'the first mobile clip')
    const bar = progressBar(), firstAudio = currentAudio.src
    endCurrentAudio()
    await until(() => audio.state?.status === 'loading', 'the mobile handoff')
    state.mobileBetweenClips = { sameBar: progressBar() === bar, progress: audio.getProgress('mobile') }
    releaseSecond(encodedAudio())
    await until(() => audio.state?.status === 'playing' && currentAudio.src !== firstAudio, 'the second mobile clip')
    endCurrentAudio()
    await until(() => !audio.state, 'the mobile audio to finish')
  } finally {
    root.unmount()
    window.fetch = originalFetch
  }
}

function checkPetSpeechControl() {
  root = createRoot(document.getElementById('root'))
  const noop = async () => {}
  const draw = text => flushSync(() => root.render(<DesktopPetChatBubble
    assistantName="助手"
    dialogSegments={[{ speaker: '助手', text, speechSegmentId: 'pet-segment', speechMessageId: 'pet-message' }]}
    voiceInputEnabled={false} ttsMode="all" permissions={[]} questions={[]} opacity={100} fontScale={100}
    isThinking onSend={noop} onAbort={noop} onPermissionReply={noop} onQuestionReply={noop} onQuestionReject={noop} />))
  draw('你好。')
  const control = document.querySelector('button[aria-label="播放这段语音"]')
  draw('你好。这里是下一句话。')
  state.petSameControl = Boolean(control && document.querySelector('button[aria-label="播放这段语音"]') === control)
  root.unmount()
}
async function run() {
  const old = segment('old', oldText)
  render(true, [old], [old]); await wait(80)
  state.initial = { active: state.active, calls: state.calls.length }
  controls.toggle(old.id, old.text, old.messageId); await wait(20)
  state.sameTurnPaused = state.paused
  render(true, [segment('old', oldText + '。新的尾巴')], [segment('old', oldText + '。新的尾巴')]); await wait(40)
  state.stillPaused = state.paused
  controls.toggle(old.id, old.text, old.messageId); await wait(20)
  state.sameTurnResumed = !state.paused
  controls.toggle(old.id, old.text, old.messageId); await wait(20)
  const oldDone = segment('old', oldText + '。新的尾巴', false)
  render(false, [oldDone], [oldDone]); await wait(30)
  const next = segment('next', newText)
  render(true, [oldDone, next], [next]); await wait(100)
  state.beforeCompletion = { active: state.active, paused: state.paused,
    calls: state.calls.filter(call => call.messageId === 'next').map(call => call.text),
    played: state.played.filter(source => source.startsWith('fixture-audio:next:')) }
  const extended = segment('next', '下一条消息的第一句。正在继续生成第二句。还有结尾')
  render(true, [oldDone, extended], [extended]); await wait(80)
  state.afterAppend = state.calls.filter(call => call.messageId === 'next').map(call => call.text)
  const diagnostics = state.diagnostics.filter(item => item.event === 'playback-group-reserved' && item.details.messageId === 'next')
  state.nextReservations = diagnostics.length
  root.unmount(); await wait(20)
  root = createRoot(document.getElementById('root'))
  state.playbackMetadataDelayMs = 100
  const buffered = segment('buffered', '仍在加载音频。后面还有内容')
  render(true, [buffered], [buffered]); await wait(30)
  state.bufferedInitially = { active: state.active, paused: state.paused }
  const bufferedDone = { ...buffered, state: 'done' }
  render(false, [bufferedDone], [bufferedDone]); await wait(10)
  const pending = segment('pending', '又一条新消息。接着生成')
  render(true, [bufferedDone, pending], [pending]); await wait(140)
  state.bufferedAcrossRun = state.played.filter(source => source.startsWith('fixture-audio:buffered:'))
  state.bufferedRunInterrupts = state.diagnostics.filter(item => item.event === 'playback-stop' && item.details.reason === 'new-run-after-paused-playback').length
  root.unmount()
  await checkManualSpeech()
  await checkMobileSpeech()
  checkPetSpeechControl()
  state.done = true
}
void run().catch(error => { state.error = String(error.stack || error); state.done = true })
