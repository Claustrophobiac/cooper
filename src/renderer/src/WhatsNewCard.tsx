import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { latestSpotlight } from '../../shared/changelog'
import { IconChevronRight, IconX } from './icons'
// Releases that only polish existing features share one picture.
import polishLight from './assets/whats-new/polish/polish.png'
import polishDark from './assets/whats-new/polish/polish-dark.png'

const api = window.cooper

// Each feature release commits a screenshot as assets/whats-new/<version>.png (and optionally
// <version>-dark.png). The card stays hidden until that file exists, unless the release is polish.
const photos = import.meta.glob<string>('./assets/whats-new/*.png', { eager: true, import: 'default' })
const photo = (name: string): string | undefined => photos[`./assets/whats-new/${name}.png`]

// The website's landscapes, in the order releases cycle through them.
const backgrounds = import.meta.glob<string>('./assets/whats-new/bg/*.jpg', { eager: true, import: 'default' })
const CYCLE = ['pins', 'hero', 'links', 'memory', 'search', 'privacy']
  .map((n) => backgrounds[`./assets/whats-new/bg/${n}.jpg`])
  .filter(Boolean)

const spotlight = latestSpotlight()
const light = spotlight ? (spotlight.polish ? polishLight : photo(spotlight.version)) : undefined
const dark = spotlight ? (spotlight.polish ? polishDark : photo(`${spotlight.version}-dark`)) : undefined
const background = spotlight && CYCLE.length ? CYCLE[spotlight.cycle % CYCLE.length] : undefined

/**
 * The release's card above the footer: a headline and a screenshot of the feature on one of the
 * website's photos. Opening it or dismissing it marks the notes as seen.
 */
export function WhatsNewCard({ unseen }: { unseen: boolean }) {
  // Hide at once on click; the snapshot catches up after markWhatsNewSeen.
  const [closed, setClosed] = useState(false)
  if (!spotlight || !light) return null
  const shown = unseen && !closed

  const close = (open: boolean) => {
    setClosed(true)
    void api.markWhatsNewSeen()
    if (open) void api.openSettings('whatsnew')
  }

  return (
    <AnimatePresence initial>
      {shown && (
        <m.div
          key={spotlight.version}
          className="whats-new-card"
          role="button"
          tabIndex={0}
          aria-label={`What’s new in Cooper ${spotlight.version}: ${spotlight.headline}`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: [0.23, 1, 0.32, 1], delay: 0.4 } }}
          exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.18, ease: 'easeOut' } }}
          onClick={() => close(true)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              close(true)
            } else if (e.key === 'Escape') close(false)
          }}
        >
          <div className="whats-new-card-head">
            <span className="whats-new-card-tag">New</span>
            <button
              type="button"
              className="whats-new-card-dismiss"
              aria-label="Dismiss"
              title="Dismiss"
              onClick={(e) => {
                e.stopPropagation()
                close(false)
              }}
            >
              <IconX size={14} aria-hidden />
            </button>
          </div>
          <div className="whats-new-card-title">
            {spotlight.headline}
            <br />
            <span className="whats-new-card-more">
              Explore what’s new
              <IconChevronRight size={12} aria-hidden />
            </span>
          </div>
          <div
            className="whats-new-card-shot"
            style={background ? { backgroundImage: `url(${background})` } : undefined}
          >
            <picture className="whats-new-card-panel">
              {dark && <source srcSet={dark} media="(prefers-color-scheme: dark)" />}
              <img src={light} alt="" draggable={false} />
            </picture>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  )
}
