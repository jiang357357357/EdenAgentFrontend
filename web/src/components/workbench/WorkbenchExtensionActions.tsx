import { ExtensionIcon } from '../plugin-ui/ExtensionIcon'
import { ActivityRailButton } from '../layout/ActivityRailButton'
import type { ExtensionMenuEntry } from './use-extension-workbench'

export function WorkbenchExtensionActions({ menus, location, activeView, onError }: {
  menus: ExtensionMenuEntry[]; location: 'toolbar' | 'activity'; activeView?: string; onError(message: string): void
}) {
  return <>{menus.filter(menu => menu.location === location).map(menu => {
    const run = () => { void Promise.resolve(menu.command.run()).catch(reason => onError(String(reason))) }
    return location === 'activity'
      ? <ActivityRailButton key={menu.command.id} label={menu.title} accessibleLabel={menu.command.title}
          icon={<ExtensionIcon icon={menu.icon} size={22} />} active={Boolean(activeView && menu.view === activeView)} onClick={run} />
      : <button type="button" key={menu.command.id} aria-label={menu.command.title} title={menu.command.title}
          className="workbench-command" onClick={run}><ExtensionIcon icon={menu.icon} size={20} /><span className="max-w-full truncate">{menu.title}</span></button>
  })}</>
}
