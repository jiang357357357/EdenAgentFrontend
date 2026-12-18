import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { resolveCoreAssetUrl, type CoreAssistant, type CoreCharacterSpineAsset } from '../../../lib/auth'
import { resolveAssistantAppearance } from '../../character/assistant-appearance'

const CallCanvas = lazy(() => import('../../character/renderer/spine/SpineCharacterCanvas')
  .then(module => ({ default: module.SpineCharacterCanvas })))

// A graphics or module-loading failure must not tear down the voice session.
class VisualBoundary extends Component<{ children: ReactNode; onFailure(): void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFailure() }
  render() { return this.state.failed ? null : this.props.children }
}

export function VoiceCallScene({ asset, onFailure, preview }: {
  asset: CoreCharacterSpineAsset; onFailure(): void; preview?: boolean
}) {
  const [ready, setReady] = useState(false)
  return <div className="voice-call-scene" data-ready={ready}>
    <VisualBoundary onFailure={onFailure}>
      <Suspense fallback={null}>
        <CallCanvas asset={asset} callFraming renderQuality={preview ? 'preview' : 'default'}
          className="absolute inset-0" onReady={() => setReady(true)} onError={onFailure} />
      </Suspense>
    </VisualBoundary>
  </div>
}

export function VoiceCallPortrait({ assistant, name }: { assistant?: CoreAssistant | null; name: string }) {
  const character = assistant?.character
  const { asset, costume } = useMemo(() => resolveAssistantAppearance(assistant, { layout: 'standee' }), [assistant])
  const costumeAvatar = resolveCoreAssetUrl(costume?.avatar_url)
  const avatar = resolveCoreAssetUrl(character?.avatar_url)
  const standing = resolveCoreAssetUrl(character?.default_standing_image_url)
  const [failed, setFailed] = useState<string[]>([])
  const image = [costumeAvatar, avatar, standing].find(url => url && !failed.includes(url))
  const standee = !image && asset?.layout === 'standee' && !failed.includes(asset.skeleton_url) ? asset : undefined
  const fail = (url: string) => setFailed(previous => [...previous, url])
  return <div className="voice-call-portrait">
    <div className="voice-call-art">
      {image ? <img key={image} src={image} alt="" data-standing={image === standing} onError={() => fail(image)} />
        : standee ? <VisualBoundary key={standee.skeleton_url} onFailure={() => fail(standee.skeleton_url)}>
          <Suspense fallback={null}>
            <CallCanvas asset={standee} renderQuality="preview" className="voice-call-standee"
              onError={() => fail(standee.skeleton_url)} />
          </Suspense>
        </VisualBoundary> : <span>{Array.from(name.trim())[0] || '助'}</span>}
    </div>
  </div>
}
