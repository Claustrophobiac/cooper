import { AnimatePresence, m } from 'motion/react'
import type { Settings } from '../../shared/settings'
import { IconChevronDown } from './icons'

const ease = [0.32, 0.72, 0, 1] as const

/** Site icons for the sample pages, drawn as small app tiles like the ones on the site's share card. */
const ICONS = {
  // The sun going down over the sea.
  sea: <path d="M4.5 9.5a4.5 4.5 0 0 1 9 0zM4 10.9h10v1.2H4zM6 13.2h6v1.2H6z" />,
  bed: <path d="M3.6 5h1.5v4.1h1.1V7.4h5.6a2.6 2.6 0 0 1 2.6 2.6v3h-1.5v-1.6H5.1V13H3.6z" />,
  key: <path fillRule="evenodd" d="M6.4 5.8a3.2 3.2 0 1 1-.01 6.4 3.2 3.2 0 0 1 .01-6.4m0 1.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6M9.2 8.2h5.4v3.3h-1.5V9.8h-1v1.2h-1.5V9.8H9.2z" />,
  hills: <path d="M3 13.2 7.2 5.6l2.5 4.4 1.3-1.9 4 5.1z" />,
  loaf: <path fillRule="evenodd" d="M9 5c3.6 0 6 1.7 6 3.9 0 1-.5 1.7-1.2 2.1v1c0 .6-.4 1-1 1H5.2c-.6 0-1-.4-1-1v-1C3.5 10.6 3 9.9 3 8.9 3 6.7 5.4 5 9 5M6.3 7.2l1.3 3h1.2l-1.3-3zm3 0 1.3 3h1.2l-1.3-3z" />,
  jar: <path fillRule="evenodd" d="M5.8 3.8h6.4v1.7H5.8zM5.6 6.3h6.8c.7.5 1 1.1 1 1.9v4.6c0 .9-.6 1.5-1.5 1.5H6.1c-.9 0-1.5-.6-1.5-1.5V8.2c0-.8.3-1.4 1-1.9m.4 1.9v1.7h6V8.2z" />
}

/** Two sample paths. `last` marks the page each one ends on, all that Classic keeps in the sidebar. */
const ROWS: { title: string; icon: keyof typeof ICONS; dark?: boolean; depth: number; parent?: boolean; last?: boolean; active?: boolean }[] = [
  { title: 'A weekend in Lisbon', icon: 'sea', depth: 0, parent: true },
  { title: 'Where to stay', icon: 'bed', dark: true, depth: 1, parent: true },
  { title: 'Little hotels in Alfama', icon: 'key', depth: 2, last: true, active: true },
  { title: 'Day trip to Sintra', icon: 'hills', dark: true, depth: 1 },
  { title: 'Sourdough for beginners', icon: 'loaf', depth: 0, parent: true },
  { title: 'Keeping a starter alive', icon: 'jar', dark: true, depth: 1, last: true }
]

/** The sidebar as it looks with links branching, or opening in the same page. Only a picture. */
export function PathsDemo({ mode }: { mode: Settings['sameSiteLinks'] }) {
  const branch = mode === 'branch'
  return (
    <div className="paths welcome-demo" aria-hidden>
      <AnimatePresence initial={false}>
        {ROWS.filter((row) => branch || row.last).map((row) => (
          <m.div
            key={row.icon}
            style={{ overflow: 'hidden' }}
            initial={{ opacity: 0, height: 0, marginLeft: row.depth * 16 }}
            animate={{ opacity: 1, height: 'auto', marginLeft: branch ? row.depth * 16 : 0 }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.4, ease }}
          >
            <div className="row node-row" data-active={row.active || undefined}>
              <span className="chevron">
                {branch && row.parent ? <IconChevronDown className="chev" data-open size={14} /> : <span className="dot" />}
              </span>
              <span className="welcome-demo-icon" data-dark={row.dark || undefined}>
                <svg viewBox="0 0 18 18" fill="currentColor">{ICONS[row.icon]}</svg>
              </span>
              <span className="node-text">
                <span className="node-title">{row.title}</span>
              </span>
            </div>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
