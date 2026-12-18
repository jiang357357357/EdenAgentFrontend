import type { WorkbenchTab } from './workbench-state'

export const workbenchTabDragType = 'application/x-eden-workbench-tab'
export type TabDropZone = 'center' | 'left' | 'right' | 'top' | 'bottom'

export interface WorkbenchTabDrag {
  tab?: WorkbenchTab
  start(id: string): void
  end(): void
  move(group: string, before?: string): void
  place(group: string, zone: TabDropZone): void
}

export function hasWorkbenchTabDrag(transfer: DataTransfer) {
  return transfer.types.includes(workbenchTabDragType)
}

export function tabDropZone(box: DOMRect, x: number, y: number, canSplit: boolean): TabDropZone {
  if (!canSplit || !box.width || !box.height) return 'center'
  const edges = [
    { zone: 'left', distance: x - box.left, width: Math.min(96, box.width / 4) },
    { zone: 'right', distance: box.right - x, width: Math.min(96, box.width / 4) },
    { zone: 'top', distance: y - box.top, width: Math.min(96, box.height / 4) },
    { zone: 'bottom', distance: box.bottom - y, width: Math.min(96, box.height / 4) },
  ] as const
  let zone: TabDropZone = 'center', nearest = 1
  for (const edge of edges) {
    const distance = edge.distance / edge.width
    if (distance >= 0 && distance < nearest) { nearest = distance; zone = edge.zone }
  }
  return zone
}
