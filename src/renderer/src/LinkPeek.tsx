import {
  IconArrowsMaximize,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconLink,
  IconReload,
  IconX
} from './icons'
import { LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { useEffect, useState } from 'react'
import { modCombo } from '../../shared/platform'
import type { LinkPeekState } from '../../shared/types'
import { siteLabel } from '../../shared/url'
import { paintRoot } from './tint'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const
// "Pop": a centred scale with a small overshoot. Keep these in step with the
// open/expand timers in main (LINK_PEEK_*_MS), which wait for the spring to settle.
const POP_SPRING = { type: 'spring', visualDuration: 0.3, bounce: 0.25 } as const
const EXPAND_SPRING = { type: 'spring', visualDuration: 0.32, bounce: 0.1 } as const
const FADE_IN = { duration: 0.12, ease: 'easeOut' } as const

/**
 * Arc-style Shift+Click Peek shell: bounded strictly to the website page area
 * (never over the sidebar), with smooth open, close, and expand-to-full-page transitions.
 */
export function LinkPeek() {
  const [st, setSt] = useState<LinkPeekState | null>(null)
  const [copied, setCopied] = useState(false)
  const [brokenIcon, setBrokenIcon] = useState(false)

  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type !== 'link-peek') return
      paintRoot(c.state.hue, c.state.colorway, c.state.vivid)
      setSt((prev) => {
        if (prev?.favicon !== c.state.favicon) setBrokenIcon(false)
        return c.state
      })
    })
  }, [])

  useEffect(() => {
    if (!st?.open) {
      setCopied(false)
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        void api.closeLinkPeek()
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void api.expandLinkPeek(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [st?.open])

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  if (!st || !st.open) return null

  const { rect, phase } = st
  const host = siteLabel(st.url)
  const heading = st.title || host || st.url
  const letter = (host || '?').slice(0, 1).toUpperCase()
  const leaving = phase === 'closing' || phase === 'expanding'
  const expanding = phase === 'expanding'

  const vw = window.innerWidth
  const vh = window.innerHeight
  const expandX = vw / 2 - (rect.x + rect.width / 2)
  const expandY = vh / 2 - (rect.y + rect.height / 2)
  const expandSX = vw / Math.max(1, rect.width)
  const expandSY = vh / Math.max(1, rect.height)

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
      <div className="link-peek-root">
        <m.div
          className="link-peek-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: leaving ? 0 : 1 }}
          transition={{ duration: leaving ? 0.16 : 0.18, ease: EASE_OUT }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !leaving) void api.closeLinkPeek()
          }}
        >
          {st.backdrop && <img src={st.backdrop} alt="" draggable={false} />}
        </m.div>

        <m.div
          className="link-peek-bar"
          style={{ left: rect.x, top: Math.max(10, rect.y - 40), width: rect.width }}
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={leaving ? { opacity: 0, y: 4, scale: 0.96 } : { opacity: 1, y: 0, scale: 1 }}
          transition={
            leaving
              ? { duration: expanding ? 0.1 : 0.11, ease: EASE_OUT }
              : { ...POP_SPRING, opacity: FADE_IN }
          }
        >
        <div className="link-peek-pill link-peek-info">
          <button
            className="link-peek-btn"
            aria-label="Back"
            title="Back"
            disabled={!st.canGoBack}
            onClick={() => void api.linkPeekBack()}
          >
            <IconChevronLeft size={15} aria-hidden />
          </button>
          <button
            className="link-peek-btn"
            aria-label="Forward"
            title="Forward"
            disabled={!st.canGoForward}
            onClick={() => void api.linkPeekForward()}
          >
            <IconChevronRight size={15} aria-hidden />
          </button>
          <button
            className="link-peek-btn"
            aria-label="Reload"
            title="Reload"
            onClick={() => void api.linkPeekReload()}
          >
            <IconReload size={13} className={st.loading ? 'link-peek-spin' : undefined} aria-hidden />
          </button>
          <span className="link-peek-sep" aria-hidden />
          <span className="link-peek-fav" aria-hidden>
            {st.favicon && !brokenIcon ? (
              <img src={st.favicon} alt="" onError={() => setBrokenIcon(true)} />
            ) : (
              <span>{letter}</span>
            )}
          </span>
          <span className="link-peek-title" title={st.url}>
            {heading}
          </span>
          {host && st.title && st.title !== host && <span className="link-peek-host">{host}</span>}
        </div>

        <div className="link-peek-actions">
          <button
            className="link-peek-pill link-peek-action"
            aria-label="Copy link"
            title="Copy link"
            onClick={() => {
              setCopied(true)
              void api.linkPeekCopy()
            }}
          >
            {copied ? <IconCheck size={14} aria-hidden /> : <IconLink size={14} aria-hidden />}
          </button>
          <button
            className="link-peek-pill link-peek-action"
            aria-label="Open in New Path"
            title="Open in New Path"
            onClick={() => void api.expandLinkPeek(true)}
          >
            <IconExternalLink size={14} aria-hidden />
          </button>
          <button
            className="link-peek-pill link-peek-expand"
            title={`Expand into current path (${modCombo('O')})`}
            onClick={(e) => void api.expandLinkPeek(e.altKey)}
          >
            <IconArrowsMaximize size={13} aria-hidden />
            <span>Expand</span>
          </button>
          <button
            className="link-peek-pill link-peek-action"
            aria-label="Close Peek"
            title="Close (Esc)"
            onClick={() => void api.closeLinkPeek()}
          >
            <IconX size={14} aria-hidden />
          </button>
        </div>
        </m.div>

        <m.div
          className="link-peek-frame"
          data-phase={phase}
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          initial={{
            borderRadius: 14,
            opacity: 0,
            scaleX: 0.9,
            scaleY: 0.9,
            x: 0,
            y: 0
          }}
          animate={
            expanding
              ? {
                  borderRadius: st.pageRadius,
                  opacity: 1,
                  scaleX: expandSX,
                  scaleY: expandSY,
                  x: expandX,
                  y: expandY
                }
              : phase === 'closing'
                ? {
                    borderRadius: 14,
                    opacity: 0,
                    scaleX: 0.94,
                    scaleY: 0.94,
                    x: 0,
                    y: 0
                  }
                : {
                    borderRadius: 14,
                    opacity: 1,
                    scaleX: 1,
                    scaleY: 1,
                    x: 0,
                    y: 0
                  }
          }
          transition={
            expanding
              ? EXPAND_SPRING
              : phase === 'closing'
                ? { duration: 0.14, ease: EASE_OUT }
                : { ...POP_SPRING, opacity: FADE_IN }
          }
        >
          {st.snapshot && <img className="link-peek-snap" src={st.snapshot} alt="" />}
        </m.div>
      </div>
      </MotionConfig>
    </LazyMotion>
  )
}
