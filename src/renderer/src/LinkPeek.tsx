import {
  IconArrowsMaximize,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconLink,
  IconReload,
  IconX
} from '@tabler/icons-react'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import type { LinkPeekState } from '../../shared/types'
import { siteLabel } from '../../shared/url'
import { paintRoot } from './tint'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const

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

  return (
    <div className="link-peek-root">
      <motion.div
        className="link-peek-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: leaving ? 0 : 1 }}
        transition={{ duration: leaving ? 0.16 : 0.18, ease: EASE_OUT }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !leaving) void api.closeLinkPeek()
        }}
      />

      <motion.div
        className="link-peek-bar"
        style={{ left: rect.x, top: Math.max(10, rect.y - 40), width: rect.width }}
        initial={{ opacity: 0, y: 8, scale: 0.985 }}
        animate={leaving ? { opacity: 0, y: 6, scale: 0.985 } : { opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: leaving ? 0.12 : 0.2, ease: EASE_OUT }}
      >
        <div className="link-peek-pill link-peek-info">
          <button
            className="link-peek-btn"
            aria-label="Back"
            title="Back"
            disabled={!st.canGoBack}
            onClick={() => void api.linkPeekBack()}
          >
            <IconChevronLeft size={15} stroke={1.9} aria-hidden />
          </button>
          <button
            className="link-peek-btn"
            aria-label="Forward"
            title="Forward"
            disabled={!st.canGoForward}
            onClick={() => void api.linkPeekForward()}
          >
            <IconChevronRight size={15} stroke={1.9} aria-hidden />
          </button>
          <button
            className="link-peek-btn"
            aria-label="Reload"
            title="Reload"
            onClick={() => void api.linkPeekReload()}
          >
            <IconReload size={13} stroke={1.9} className={st.loading ? 'link-peek-spin' : undefined} aria-hidden />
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
            {copied ? <IconCheck size={14} stroke={2} aria-hidden /> : <IconLink size={14} stroke={1.85} aria-hidden />}
          </button>
          <button
            className="link-peek-pill link-peek-action"
            aria-label="Open in new trail"
            title="Open in new trail"
            onClick={() => void api.expandLinkPeek(true)}
          >
            <IconExternalLink size={14} stroke={1.85} aria-hidden />
          </button>
          <button
            className="link-peek-pill link-peek-expand"
            title="Expand into current trail (⌘O)"
            onClick={(e) => void api.expandLinkPeek(e.altKey)}
          >
            <IconArrowsMaximize size={13} stroke={2} aria-hidden />
            <span>Expand</span>
          </button>
          <button
            className="link-peek-pill link-peek-action"
            aria-label="Close Peek"
            title="Close (Esc)"
            onClick={() => void api.closeLinkPeek()}
          >
            <IconX size={14} stroke={2} aria-hidden />
          </button>
        </div>
      </motion.div>

      <motion.div
        className="link-peek-frame"
        data-phase={phase}
        initial={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          borderRadius: 14,
          opacity: 0,
          scale: 0.94,
          y: 14
        }}
        animate={
          expanding
            ? {
                left: 0,
                top: 0,
                width: window.innerWidth,
                height: window.innerHeight,
                borderRadius: st.pageRadius,
                opacity: 1,
                scale: 1,
                y: 0
              }
            : phase === 'closing'
              ? {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                  borderRadius: 14,
                  opacity: 0,
                  scale: 0.94,
                  y: 14
                }
              : {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                  borderRadius: 14,
                  opacity: 1,
                  scale: 1,
                  y: 0
                }
        }
        transition={{ duration: expanding ? 0.21 : phase === 'closing' ? 0.17 : 0.2, ease: EASE_OUT }}
      >
        {st.snapshot && <img className="link-peek-snap" src={st.snapshot} alt="" />}
      </motion.div>
    </div>
  )
}
