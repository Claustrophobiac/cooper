import { AnimatePresence, m } from 'motion/react'
import { useState } from 'react'
import { latestSpotlight } from '../../shared/changelog'
import { IconChevronRight, IconX } from './icons'
import { WhatsNewArt } from './WhatsNewArt'
// Releases that only polish existing features share one picture.
import polishLight from './assets/whats-new/polish/polish.png'
import polishDark from './assets/whats-new/polish/polish-dark.png'

const api = window.cooper

// Each feature release commits a screenshot as assets/whats-new/<version>.png (and optionally
// <version>-dark.png). The card stays hidden until that file exists, unless the release is polish.
const photos = import.meta.glob<string>('./assets/whats-new/*.png', { eager: true, import: 'default' })
const photo = (name: string): string | undefined => photos[`./assets/whats-new/${name}.png`]

const spotlight = latestSpotlight()
const light = spotlight ? (spotlight.polish ? polishLight : photo(spotlight.version)) : undefined
const dark = spotlight ? (spotlight.polish ? polishDark : photo(`${spotlight.version}-dark`)) : undefined

/**
 * The release's card above the footer: a headline, and a screenshot of the feature or the agent's
 * face over one of the website's space colonies. Opening it or dismissing it marks the notes as seen.
 */
export function WhatsNewCard({ unseen }: { unseen: boolean }) {
  // Hide at once on click; the snapshot catches up after markWhatsNewSeen.
  const [closed, setClosed] = useState(false)
  if (!spotlight || (!light && !spotlight.agent)) return null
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
          <WhatsNewArt release={spotlight.cycle} agent={spotlight.agent}>
            {!spotlight.agent && (
              <picture className="whats-new-card-panel">
                {dark && <source srcSet={dark} media="(prefers-color-scheme: dark)" />}
                <img src={light} alt="" draggable={false} />
              </picture>
            )}
          </WhatsNewArt>
        </m.div>
      )}
    </AnimatePresence>
  )
}
