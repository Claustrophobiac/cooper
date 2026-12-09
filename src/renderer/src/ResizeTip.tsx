import { useEffect, useRef } from 'react'

const api = window.cooper

/** The sidebar-edge hint, in its own small view so it can sit over the page. */
export function ResizeTip() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'tip-show') return
        void api.ready().then((s) => {
          const sp = s.spaces.find((x) => x.id === s.activeSpaceId)
          if (sp) document.documentElement.style.setProperty('--h', String(sp.hue))
        })
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        ref.current?.animate(
          [
            { opacity: 0, transform: 'scale(0.97)' },
            { opacity: 1, transform: 'none' }
          ],
          { duration: 125, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
        )
      }),
    []
  )
  return (
    <div className="resize-tip-view">
      <div ref={ref} className="resize-tip">
        Drag to resize sidebar
      </div>
    </div>
  )
}
