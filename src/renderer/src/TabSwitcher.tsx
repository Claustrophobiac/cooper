import { IconGlobe, IconPin } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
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
  useEffect(() => window.cooper.onCommand(c => {
    if (c.type !== 'tab-cycle') return
    paintRoot(c.hue, c.colorway, c.vivid)
    document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
    setState(c)
  }), [])
  if (!state) return null
  const { rows, index, start, total } = state
  return (
    <div className="palette-backdrop tab-switcher">
      <div className="palette">
        <div className="tab-switcher-heading">
          <span>Recent pages</span><span>{index + 1} / {total}</span>
        </div>
        <div className="tab-switcher-list" role="listbox" aria-label="Recent pages" aria-activedescendant={`recent-${index}`}>
          {rows.map((row, i) => (
            <div key={start + i} id={`recent-${start + i}`} role="option" aria-selected={index === start + i}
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
