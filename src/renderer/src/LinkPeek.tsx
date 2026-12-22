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
import { LoadLayer } from './LoadLayer'
import { paintRoot } from './tint'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const
// "Pop": a centred scale with a small overshoot. Main places the live page only when the
// frame acks it has settled (linkPeekSettled), so the tight restDelta keeps that hand-off
// from snapping the page into place.
const POP_SPRING = { type: 'spring', visualDuration: 0.22, bounce: 0.2, restDelta: 0.001 } as const
const EXPAND_SPRING = { type: 'spring', visualDuration: 0.25, bounce: 0, restDelta: 0.001 } as const
const FADE_IN = { duration: 0.1, ease: 'easeOut' } as const
// The frame opens from and closes to this scale; the bar shares it so the two stay one object.
const REST_SCALE = 0.9
// Pop out: the frame shrinks right away and only fades once the shrink has read, so the
// dismiss is visible instead of a fast fade that looks like the page just vanished.
const POP_OUT_MS = 0.2
const POP_OUT = {
  duration: POP_OUT_MS,
  ease: EASE_OUT,
  opacity: { duration: POP_OUT_MS, times: [0, 0.35, 1], ease: 'easeIn' }
} as const

/**
 * Arc-style Shift+Click Peek shell: bounded strictly to the website page area
 * (never over the sidebar), with smooth open, close, and expand-to-full-page transitions.
 */
export function LinkPeek() {
  const [st, setSt] = useState<LinkPeekState | null>(null)
  const [copied, setCopied] = useState(false)
  const [brokenIcon, setBrokenIcon] = useState(false)
  // The close/expand snapshot that has decoded and painted, so the exit can start from it.
  const [paintedSnap, setPaintedSnap] = useState<string | null>(null)

  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type !== 'link-peek') return
      paintRoot(c.state.hue, c.state.colorway, c.state.vivid)
      document.documentElement.toggleAttribute('data-reduce-motion', c.state.reduceMotion)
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
  // Hold every layer at rest until the snapshot standing in for the live page has painted;
  // main keeps the live page on top until then.
  const held = leaving && !!st.snapshot && paintedSnap !== st.snapshot
  const exiting = leaving && !held
  const expanding = exiting && phase === 'expanding'
  const closing = exiting && phase === 'closing'

  const vw = window.innerWidth
  const vh = window.innerHeight
  const expandX = vw / 2 - (rect.x + rect.width / 2)
  const expandY = vh / 2 - (rect.y + rect.height / 2)
  const expandSX = vw / Math.max(1, rect.width)
  const expandSY = vh / Math.max(1, rect.height)
  // The bar scales about the frame's centre, so it rides the frame's top edge instead of
  // drifting away from it while the frame pops in or out.
  const barTop = Math.max(10, rect.y - 40)
  const barOrigin = `50% ${rect.y + rect.height / 2 - barTop}px`

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion={st.reduceMotion ? 'always' : 'user'}>
      <div className="link-peek-root">
        <m.div
          className="link-peek-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: exiting ? 0 : 1 }}
          transition={{ duration: exiting ? POP_OUT_MS : 0.15, ease: EASE_OUT }}
          onMouseDown={(e) => {
            if (!st.signIn && e.target === e.currentTarget && !leaving) void api.closeLinkPeek()
          }}
        >
          {st.backdrop && <img src={st.backdrop} alt="" draggable={false} />}
        </m.div>

        <m.div
          className="link-peek-bar"
          data-sign-in={st.signIn || undefined}
          style={{ left: rect.x, top: barTop, width: rect.width, transformOrigin: barOrigin }}
          initial={{ opacity: 0, scale: REST_SCALE }}
          animate={
            expanding
              ? { opacity: 0, scale: 1 }
              : closing
                ? { opacity: [1, 1, 0], scale: REST_SCALE }
                : { opacity: 1, scale: 1 }
          }
          transition={
            expanding
              ? { duration: 0.1, ease: EASE_OUT }
              : closing
                ? POP_OUT
                : { ...POP_SPRING, opacity: FADE_IN }
          }
        >
        <div className="link-peek-pill link-peek-info" aria-busy={st.loading}>
          <LoadLayer loading={st.loading} progress={st.progress} />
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
            <IconReload size={13} aria-hidden />
          </button>
          <span className="link-peek-sep" aria-hidden />
          <span className="link-peek-fav" data-loading={(st.loading && !st.reduceMotion) || undefined} aria-hidden>
            {st.favicon && !brokenIcon ? (
              <img src={st.favicon} alt="" onError={() => setBrokenIcon(true)} />
            ) : (
              <span>{letter}</span>
            )}
          </span>
          <span className="link-peek-title" title={st.url}>
            {heading}
          </span>
          {!st.signIn && host && st.title && st.title !== host && <span className="link-peek-host">{host}</span>}
        </div>

        <div className="link-peek-actions">
          {st.signIn ? (
            <button
              className="link-peek-pill link-peek-action"
              aria-label="Open in a separate window"
              title="Open in a separate window"
              onClick={() => void api.expandLinkPeek(false)}
            >
              <IconExternalLink size={14} aria-hidden />
            </button>
          ) : (
            <>
              <button
                className="link-peek-pill link-peek-action"
                aria-label="Copy link"
                title="Copy link"
                onClick={() => {
                  setCopied(true)
                  void api.linkPeekCopy()
                }}
              >
                <m.span
                  key={copied ? 'copied' : 'link'}
                  className="link-peek-copy-icon"
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.15, ease: EASE_OUT }}
                >
                  {copied ? <IconCheck size={14} aria-hidden /> : <IconLink size={14} aria-hidden />}
                </m.span>
              </button>
              {st.canBranch && (
                <button
                  className="link-peek-pill link-peek-action"
                  aria-label="Open in New Path"
                  title="Open in New Path"
                  onClick={() => void api.expandLinkPeek(true)}
                >
                  <IconExternalLink size={14} aria-hidden />
                </button>
              )}
              <button
                className="link-peek-pill link-peek-expand"
                title={st.canBranch ? `Expand into current path (${modCombo('O')})` : `Expand into new path (${modCombo('O')})`}
                onClick={(e) => void api.expandLinkPeek(e.altKey)}
              >
                <IconArrowsMaximize size={13} aria-hidden />
                <span>Expand</span>
              </button>
            </>
          )}
          <button
            className="link-peek-pill link-peek-action"
            aria-label={st.signIn ? 'Close sign-in' : 'Close Peek'}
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
            scaleX: REST_SCALE,
            scaleY: REST_SCALE,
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
              : closing
                ? {
                    borderRadius: 14,
                    opacity: [1, 1, 0],
                    scaleX: REST_SCALE,
                    scaleY: REST_SCALE,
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
          transition={expanding ? EXPAND_SPRING : closing ? POP_OUT : { ...POP_SPRING, opacity: FADE_IN }}
          onAnimationComplete={() => {
            if (held) return
            const step = phase === 'opening' ? 'opened' : closing ? 'closed' : expanding ? 'expanded' : null
            if (step) void api.linkPeekSettled(st.seq, step)
          }}
        >
          {!st.snapshot && (
            // Stands in while the frame pops open, before the live page is placed over it.
            <div className="link-peek-placeholder" aria-hidden>
              <span className="link-peek-placeholder-fav">
                {st.favicon && !brokenIcon ? <img src={st.favicon} alt="" /> : <span>{letter}</span>}
              </span>
              <span className="link-peek-placeholder-title">{heading}</span>
            </div>
          )}
          {st.snapshot && (
            <img
              className="link-peek-snap"
              src={st.snapshot}
              alt=""
              onError={() => setPaintedSnap(st.snapshot)}
              onLoad={(e) => {
                const snap = st.snapshot
                const seq = st.seq
                void e.currentTarget
                  .decode()
                  .catch(() => {})
                  .then(() =>
                    // Two frames: the decoded snapshot is on screen before main drops the live page.
                    requestAnimationFrame(() =>
                      requestAnimationFrame(() => {
                        setPaintedSnap(snap)
                        void api.linkPeekSettled(seq, 'snapshot')
                      })
                    )
                  )
              }}
            />
          )}
        </m.div>
      </div>
      </MotionConfig>
    </LazyMotion>
  )
}
