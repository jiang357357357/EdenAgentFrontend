import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { minimumEditorExtent, type EditorLayout } from './editor-layout'
import { WorkbenchSeparator } from './WorkbenchSeparator'
export function EditorGrid({ layout, onResize, renderGroup }: { layout:EditorLayout;onResize(id:string,ratio:number):void;renderGroup(id:string):ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  const vertical = layout.type === 'split' && layout.axis === 'vertical'
  useLayoutEffect(() => {
    const node = root.current
    if (!node) return
    const measure = () => setAvailable(Math.max(0, (vertical ? node.clientHeight : node.clientWidth) - 4))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [layout.type, vertical])
  if (layout.type === 'group') return renderGroup(layout.id)
  const axis = vertical ? 'height' : 'width'
  const first = minimumEditorExtent(layout.children[0])[axis]
  const second = minimumEditorExtent(layout.children[1])[axis]
  const size = available || first + second
  const scale = Math.min(1, size / (first + second))
  const min = Math.round(first * scale)
  const max = Math.max(min, size - Math.round(second * scale))
  const value = Math.min(max, Math.max(min, Math.round(size * layout.ratio)))
  const ratio = value / size
  return <div ref={root} className="workbench-editor-split" data-axis={layout.axis}>
    <div className="workbench-editor-child" style={{flexGrow:ratio}}><EditorGrid layout={layout.children[0]} onResize={onResize} renderGroup={renderGroup}/></div>
    <WorkbenchSeparator label={vertical?'编辑器分组高度':'编辑器分组宽度'} value={value} min={min} max={max}
      horizontal={vertical} onChange={next=>onResize(layout.id,next/size)}/>
    <div className="workbench-editor-child" style={{flexGrow:1-ratio}}><EditorGrid layout={layout.children[1]} onResize={onResize} renderGroup={renderGroup}/></div>
  </div>
}
