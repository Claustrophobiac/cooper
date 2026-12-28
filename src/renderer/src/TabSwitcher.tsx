import { IconGlobe } from './icons'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { UiCommand } from '../../shared/types'
import { paintRoot } from './tint'

// Card width plus the gap, and the strip's side padding. cardsThatFit in main uses the same sizes.
const GAP = 14
const PITCH = 224 + GAP
const EDGE = 20

function SiteIcon({ src, size }: { src: string | null; size: number }) {
  const [failed, setFailed] = useState(false)
  return src && !failed
    ? <img src={src} width={size} height={size} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <IconGlobe size={size} aria-hidden />
}

export function TabSwitcher() {
  const [state, setState] = useState<Extract<UiCommand, { type: 'tab-cycle' }>>()
  const highlighted = useRef(-1)
  const lastStart = useRef(0)
  useEffect(() => window.cooper.onCommand(c => {
    if (c.type !== 'tab-cycle') return
    paintRoot(c.hue, c.colorway, c.vivid)
    document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
    document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
    highlighted.current = c.index
    setState(c)
  }), [])
  const session = state?.session
  useEffect(() => {
    if (session === undefined) return
    let delta = 0
    let last = 0
    const wheel = (e: WheelEvent) => {
      // Ctrl+wheel would otherwise zoom the overlay. Accumulate small trackpad deltas.
      e.preventDefault()
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      if (e.timeStamp - last > 180 || delta * e.deltaY < 0) delta = 0
      last = e.timeStamp
      delta += e.deltaY
      if (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(delta) < 40) return
      window.cooper.cyclePointer(session, 'step', Math.sign(delta))
      delta = 0
    }
    window.addEventListener('wheel', wheel, { passive: false })
    return () => window.removeEventListener('wheel', wheel)
  }, [session])
  if (!state) return null
  const { rows, index, start, first, visible, total } = state
  const stripWidth = total * PITCH - GAP + EDGE * 2
  // Wrapping from one end to the other jumps. Sliding past cards that aren't there would show a blank strip.
  const slide = Math.abs(start - lastStart.current) <= 1
  lastStart.current = start
  return (
    <div className="palette-backdrop tab-switcher"
      onContextMenu={e => e.preventDefault()}
      onMouseDown={e => {
        e.preventDefault()
        // macOS may deliver Control-click as a secondary press.
        if (e.button !== 0 && !(e.button === 2 && e.ctrlKey && window.cooper.platform === 'darwin')) return
        const card = (e.target as Element).closest<HTMLElement>('[role="option"]')
        if (card) window.cooper.cyclePointer(state.session, 'select', Number(card.dataset.index))
        else if (e.target === e.currentTarget) window.cooper.cyclePointer(state.session, 'cancel', 0)
      }}>
      <div key={session} className="tab-strip" data-scrolls={total > visible || undefined}
        style={{ '--strip': stripWidth + 'px' } as CSSProperties}>
        <div className="tab-strip-clip">
          <div className="tab-strip-track" role="listbox" aria-label="Recent pages" aria-orientation="horizontal"
            aria-activedescendant={`recent-${index}`} data-jump={!slide || undefined}
            style={{ width: stripWidth, '--x': start * PITCH + 'px' } as CSSProperties}>
            {rows.map((row, i) => {
              const at = first + i
              return (
                <div key={at} id={`recent-${at}`} role="option" data-index={at} className="tab-card"
                  style={{ left: EDGE + at * PITCH }}
                  onMouseMove={e => {
                    // Mounting or sliding under a stationary cursor must leave keyboard selection intact.
                    if ((!e.movementX && !e.movementY) || highlighted.current === at) return
                    highlighted.current = at
                    window.cooper.cyclePointer(state.session, 'hover', at)
                  }}
                  aria-label={`${row.title}, ${row.subtitle}`}
                  aria-selected={index === at} aria-posinset={at + 1} aria-setsize={total}>
                  <div className="tab-card-picture">
                    {row.picture
                      ? <img className="tab-card-shot" src={row.picture} alt="" draggable={false} />
                      : <SiteIcon key={row.favicon} src={row.favicon} size={32} />}
                  </div>
                  <div className="tab-card-caption">
                    <SiteIcon key={row.favicon} src={row.favicon} size={16} />
                    <span>{row.title}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
