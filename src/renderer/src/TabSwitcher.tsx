import { IconGlobe, IconPin } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import type { UiCommand } from '../../shared/types'
import { ShortcutHint } from './ShortcutHint'
import { paintRoot } from './tint'

function SiteIcon({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false)
  return src && !failed
    ? <img src={src} width={18} height={18} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <IconGlobe size={18} aria-hidden />
}

export function TabSwitcher() {
  const [state, setState] = useState<Extract<UiCommand, { type: 'tab-cycle' }>>()
  const highlighted = useRef(-1)
  useEffect(() => window.cooper.onCommand(c => {
    if (c.type !== 'tab-cycle') return
    paintRoot(c.hue, c.colorway, c.vivid)
    document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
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
  const { rows, index, start, total } = state
  return (
    <div className="palette-backdrop tab-switcher"
      onContextMenu={e => e.preventDefault()}
      onMouseDown={e => {
        e.preventDefault()
        // macOS may deliver Control-click as a secondary press.
        if (e.button !== 0 && !(e.button === 2 && e.ctrlKey && window.cooper.platform === 'darwin')) return
        const row = (e.target as Element).closest<HTMLElement>('[role="option"]')
        if (row) window.cooper.cyclePointer(state.session, 'select', Number(row.dataset.index))
        else if (e.target === e.currentTarget) window.cooper.cyclePointer(state.session, 'cancel', 0)
      }}>
      <div className="palette">
        <div className="tab-switcher-heading">
          <span>Recent pages</span><span>{index + 1} / {total}</span>
        </div>
        <div className="tab-switcher-list" role="listbox" aria-label="Recent pages" aria-activedescendant={`recent-${index}`}>
          {rows.map((row, i) => (
            <div key={start + i} id={`recent-${start + i}`} role="option" data-index={start + i}
              onMouseMove={e => {
                // Mounting or paging under a stationary cursor must leave keyboard selection intact.
                if ((!e.movementX && !e.movementY) || highlighted.current === start + i) return
                highlighted.current = start + i
                window.cooper.cyclePointer(state.session, 'hover', start + i)
              }}
              aria-selected={index === start + i}
              aria-posinset={start + i + 1} aria-setsize={total} className="palette-row">
              <SiteIcon key={row.favicon} src={row.favicon} />
              <div className="tab-switcher-copy">
                <div className="palette-title">{row.title}</div>
                <div className="palette-meta">{row.subtitle}</div>
              </div>
              {row.pinned && <IconPin size={16} aria-hidden />}
            </div>
          ))}
        </div>
        <div className="palette-foot">
          <ShortcutHint keys={state.forward} label="forward" />
          <ShortcutHint keys={state.back} label="back" />
        </div>
      </div>
    </div>
  )
}
