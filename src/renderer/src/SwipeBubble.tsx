import { IconChevronLeft } from './icons'
import { useEffect, useRef } from 'react'
import { paintRoot } from './tint'

const api = window.cooper

// How far the bubble has come in from the edge for a given pull (1 = the
// threshold): with the fingers up to it, then just a little more.
const HIDDEN = -48 // px: tucked past the edge
const PAST = 8 // px it can still give past the threshold
const SMALL = 0.8 // scale it grows from
function reach(p: number): number {
  return p <= 1 ? HIDDEN * (1 - p) : PAST * (1 - Math.exp(-(p - 1) * 4))
}

/** The back/forward bubble a two-finger swipe pulls in from the side. */
export function SwipeBubble() {
  const view = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const b = el.current!
    const root = view.current!
    let startX = HIDDEN
    let startOpacity = 0

    return api.onCommand((c) => {
      if (c.type !== 'swipe') return
      if (c.phase === 'end') {
        b.dataset.exit = c.go ? 'commit' : 'cancel'
        b.style.opacity = '0'
        // Going: a quick flick lets go early, so finish filling in and arrive
        // before fading. Not going: back out the way it came.
        if (c.go) b.setAttribute('data-armed', '')
        else b.removeAttribute('data-armed')
        b.style.scale = c.go ? '1' : String(SMALL)
        const x = c.go ? 0 : root.dataset.side === 'forward' ? -HIDDEN : HIDDEN
        b.style.transform = `translateX(${x}px)`
        return
      }

      document.documentElement.toggleAttribute('data-reduce-motion', !!c.reduceMotion)
      const side = c.dir === 'forward' ? -1 : 1
      const sameSide = root.dataset.side === c.dir
      if (b.dataset.exit || !sameSide) {
        startX = HIDDEN
        startOpacity = 0
        // Only sample the compositor when taking over an unfinished exit.
        if (sameSide && b.dataset.exit) {
          const current = getComputedStyle(b)
          startOpacity = Number(current.opacity)
          if (startOpacity && current.transform !== 'none') {
            startX = side * new DOMMatrixReadOnly(current.transform).m41
          }
        }
        delete b.dataset.exit
        root.dataset.side = c.dir
        if (c.hue !== undefined) {
          paintRoot(c.hue, c.colorway, c.vivid)
        } else {
          void api.ready().then((st) => {
            const sp = st.spaces.find((x) => x.id === st.activeSpaceId)
            if (sp) paintRoot(sp.hue, st.prefs.colorway, sp.vivid)
          })
        }
      }
      // Follow input directly. Any interrupted exit blends out by the threshold.
      const p = c.progress
      if (p === 0 || p >= 1) {
        startX = HIDDEN
        startOpacity = 0
      }
      const x = reach(p) + (startX - HIDDEN) * Math.max(0, 1 - p)
      b.style.transform = `translateX(${side * x}px)`
      // Solid by the time half of it shows, so it reads as an object, not a ghost.
      b.style.opacity = String(Math.min(1, startOpacity + (1 - startOpacity) * p * 1.6))
      b.style.scale = String(Math.min(1, SMALL + (1 - SMALL) * p))
      b.toggleAttribute('data-armed', p >= 1)
    })
  }, [])

  return (
    <div ref={view} className="swipe-bubble-view">
      <div ref={el} className="swipe-bubble">
        <IconChevronLeft size={18} />
      </div>
    </div>
  )
}
