import type { PluginUiModule } from '@eden/api'
import type { WorkbenchDocument } from './workbench-state'
import { sideEditorGroup } from './editor-layout.ts'

export type PluginSlot = PluginUiModule['document']['views'][number]['slot']
export const pluginSlots: readonly PluginSlot[] = ['page','sidebar_panel','tool_card','full_page','bottom_panel','floating_window']
export const pluginSlotTitles: Record<PluginSlot,string>={page:'侧边面板',sidebar_panel:'侧边工具',tool_card:'工具卡片',full_page:'独占页面',bottom_panel:'工具面板',floating_window:'浮动窗口'}
export function fixedPluginGroup(slot?: PluginSlot) {
  if(slot==='sidebar_panel')return 'auxiliary'
  if(slot==='bottom_panel')return 'panel'
  if(slot==='full_page')return 'application'
  if(slot==='floating_window')return 'floating'
  return undefined
}
export function canPlaceDocument(tab: WorkbenchDocument, group: string) {
  const fixed=tab.kind==='plugin'?fixedPluginGroup(tab.slot):undefined
  if (tab.kind === 'start') return group === sideEditorGroup
  if (tab.kind === 'shared-file') return ![sideEditorGroup, 'auxiliary', 'panel', 'application', 'floating'].includes(group)
  if (tab.kind === 'file' && group === sideEditorGroup) return false
  if (tab.kind === 'chat' || tab.kind === 'browser' || tab.kind === 'workspace') return group !== 'auxiliary' && group !== 'panel' && group !== 'application' && group !== 'floating'
  return fixed ? group===fixed : group!=='application'&&group!=='floating'
}
export function movableDocument(tab: WorkbenchDocument) { return tab.kind!=='start'&&(tab.kind!=='plugin'||!fixedPluginGroup(tab.slot)) }
