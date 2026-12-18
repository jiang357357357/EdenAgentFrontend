import { useState } from 'react'
import { Puzzle } from 'lucide-react'
import { extensionIconKey, type ExtensionContributions, type ExtensionIconName, type PluginUiModule } from '@eden/api'
import type { PluginUiLoadedView } from '../../lib/plugin-ui-runtime'
import { extensionIcons } from './extension-icon-library'
import { usePluginUi } from './PluginUiProvider'

type ResourceModule = PluginUiModule & { resources?: Record<string, string> }
type Menu = ExtensionContributions['menus'][number]

export function resolveIcon(module: ResourceModule, icon = module.document.icon) {
  if (!icon || icon.startsWith('lucide:')) return icon
  const name = extensionIconKey(icon)
  if (!module.assets?.[name]) return
  const uri = module.resources?.[name]
  if (uri && /^data:image\/(?:svg\+xml|png);base64,[A-Za-z0-9+/]+=*$/.test(uri)) return uri
}

export function menuIcon(module: ResourceModule, menu: Menu, currentView?: string) {
  const doc = module.document
  if (doc.apiVersion !== 2) return
  const command = doc.contributes.commands.find(item => item.id === menu.command)
  const view = doc.views.find(item => item.id === (menu.view ?? currentView))
  return resolveIcon(module, menu.icon ?? command?.icon ?? view?.icon)
}

export function ExtensionIcon({ icon, size = 16 }: { icon?: string; size?: number }) {
  const [failed, setFailed] = useState<string>()
  if (icon?.startsWith('data:image/svg+xml;base64,')) {
    const mask = 'url("' + icon + '") center / contain no-repeat'
    return <i aria-hidden="true" className="extension-icon inline-block shrink-0 bg-current"
      style={{ width: 'var(--extension-icon-size, ' + size + 'px)', height: 'var(--extension-icon-size, ' + size + 'px)', mask, WebkitMask: mask }} />
  }
  if (icon?.startsWith('data:image/png;base64,') && icon !== failed)
    return <img alt="" draggable={false} className="extension-icon shrink-0 object-contain" width={size} height={size}
      style={{ width: 'var(--extension-icon-size, ' + size + 'px)', height: 'var(--extension-icon-size, ' + size + 'px)' }}
      src={icon} onError={() => setFailed(icon)} />
  const name = icon?.slice(7) as ExtensionIconName
  const Icon = icon?.startsWith('lucide:') && Object.hasOwn(extensionIcons, name) ? extensionIcons[name] : Puzzle
  return <Icon aria-hidden="true" size={size} className="shrink-0" />
}

export function ViewIcon({ view, size }: { view?: PluginUiLoadedView; size?: number }) {
  return <ExtensionIcon size={size} icon={view && resolveIcon(view.module, view.view.icon)} />
}

export function ExtensionTabIcon({ viewKey }: { viewKey: string }) {
  const { views } = usePluginUi()
  return <ViewIcon view={views.find(item => item.key === viewKey)} size={15} />
}
