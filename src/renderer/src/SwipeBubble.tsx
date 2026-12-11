import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { paintRoot } from './tint'

const api = window.cooper

// How far the bubble has come in from the edge for a given pull (1 = the
// threshold): with the fingers up to it, then just a little more.
const HIDDEN = -48 // px: tucked past the edge
const PAST = 6 // px it can still give past the threshold
function reach(p: number): number {
  return p <= 1 ? HIDDEN * (1 - p) : PAST * (1 - Math.exp(-(p - 1) * 2))
}

/** The back/forward bubble a two-finger swipe pulls in from the side. */
export function SwipeBubble() {
  const [dir, setDir] = useState<'back' | 'forward'>('back')
  const [armed, setArmed] = useState(false)
  const el = useRef<HTMLDivElement>(null)
  // The bubble chases where the fingers put it, a frame at a time, so uneven
  // wheel events still come out as smooth motion.
  const m = useRef({ x: HIDDEN, target: HIDDEN, raf: 0, last: 0 })

  useEffect(() => {
    const s = m.current
    const paint = () => {
      const b = el.current
      if (!b) return
      const side = b.dataset.side === 'forward' ? -1 : 1
      b.style.transform = `translateX(${side * s.x}px)`
      b.style.opacity = String(Math.min(1, 1 - s.x / HIDDEN))
    }
    const frame = (now: number) => {
      const dt = Math.min(48, now - (s.last || now - 16))
      s.last = now
      s.x += (s.target - s.x) * (1 - Math.exp(-dt / 30))
      if (Math.abs(s.target - s.x) < 0.1) s.x = s.target
      paint()
      s.raf = s.x === s.target ? 0 : requestAnimationFrame(frame)
    }
    const off = api.onCommand((c) => {
      if (c.type !== 'swipe') return
      const b = el.current
      if (c.phase === 'move') {
        if (b?.dataset.leaving) {
          // A new swipe while the last one's bubble is still going.
          delete b.dataset.leaving
          b.style.transition = ''
          Object.assign(s, { x: HIDDEN, last: 0 })
          if (c.hue !== undefined) {
            paintRoot(c.hue, c.colorway, c.vivid)
          } else {
            void api.ready().then((st) => {
              const sp = st.spaces.find((x) => x.id === st.activeSpaceId)
              if (sp) paintRoot(sp.hue, st.prefs.colorway, sp.vivid)
            })
          }
        }
        if (b) b.dataset.side = c.dir
        setDir(c.dir)
        setArmed(c.progress >= 1)
        s.target = reach(c.progress)
        if (!s.raf) {
          s.last = 0
          s.raf = requestAnimationFrame(frame)
        }
      } else {
        cancelAnimationFrame(s.raf)
        s.raf = 0
        if (!b) return
        b.dataset.leaving = '1'
        b.style.transition = 'opacity 200ms cubic-bezier(0.23, 1, 0.32, 1)'
        b.style.opacity = '0'
        s.target = HIDDEN
      }
    })
    return () => {
      off()
      cancelAnimationFrame(s.raf)
    }
  }, [])

  const Icon = dir === 'forward' ? IconChevronRight : IconChevronLeft
  return (
    <div className="swipe-bubble-view" data-side={dir}>
      <div ref={el} className="swipe-bubble" data-side={dir} data-leaving="1" data-armed={armed || undefined} style={{ opacity: 0 }}>
        <Icon size={18} stroke={2.25} />
      </div>
    </div>
  )
}
