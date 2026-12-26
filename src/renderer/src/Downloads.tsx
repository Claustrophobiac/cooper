import { IconCircleArrowDown, IconChevronRight, IconFileCheck, IconFileDownload, IconFileX, IconX } from './icons'
import { AnimatePresence, m } from 'motion/react'
import { memo, useEffect, useRef, useState } from 'react'
import { altClickLabel, fileManagerName } from '../../shared/platform'
import type { DownloadsClickMode } from '../../shared/settings'
import type { DownloadInfo } from '../../shared/types'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const
/** The popover lists the latest few; the downloads page has them all. */
const RECENT = 8

function size(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function timeLeft(d: DownloadInfo): string {
  const elapsed = (Date.now() - d.startedAt) / 1000
  if (!d.total || elapsed < 1 || !d.received) return ''
  const s = Math.ceil((d.total - d.received) / (d.received / elapsed))
  return s < 60 ? ` · ${s} s left` : ` · ${Math.ceil(s / 60)} min left`
}

export function status(d: DownloadInfo): string {
  if (d.missing) return 'Deleted'
  if (d.state === 'progressing')
    return d.total ? `${size(d.received)} of ${size(d.total)}${timeLeft(d)}` : size(d.received)
  if (d.state === 'completed') return size(d.received || d.total)
  if (d.state === 'cancelled') return 'Cancelled'
  return d.total ? `Failed at ${Math.round((d.received / d.total) * 100)}%` : 'Failed'
}

/** The short form for a one-line row: the size, how far along, or what went wrong. */
function brief(d: DownloadInfo): string {
  if (d.missing) return 'Deleted'
  if (d.state === 'progressing') return d.total ? `${Math.round(progressOf(d) * 100)}%` : size(d.received)
  if (d.state === 'completed') return size(d.received || d.total)
  if (d.state === 'cancelled') return 'Cancelled'
  return 'Failed'
}

type FillState = DownloadInfo['state'] | 'idle'

/**
 * The same fill a loading page's row gets: a second highlight layer that
 * grows with progress, runs to the end and fades. A failed download's fill
 * stays where it stopped, tinted.
 */
export function Fill({ p, state }: { p: number; state: FillState }) {
  const [shown, setShown] = useState(state === 'progressing' || state === 'interrupted')
  const [done, setDone] = useState(false)
  const [w, setW] = useState(p)
  useEffect(() => {
    if (state === 'progressing') {
      setShown(true)
      setDone(false)
      setW(p)
      return
    }
    if (state === 'interrupted') {
      setW(p)
      return
    }
    if (!shown) return
    const cancelled = state === 'cancelled'
    if (!cancelled) setW(1)
    const fade = setTimeout(() => setDone(true), cancelled ? 0 : 250)
    const gone = setTimeout(() => setShown(false), cancelled ? 300 : 550)
    return () => {
      clearTimeout(fade)
      clearTimeout(gone)
    }
  }, [p, state])
  if (!shown) return null
  return (
    <span
      className="load-layer"
      data-done={done || undefined}
      data-failed={state === 'interrupted' || undefined}
      style={{ clipPath: `inset(0 ${((1 - w) * 100).toFixed(2)}% 0 0)` }}
      aria-hidden
    />
  )
}

export function progressOf(d: DownloadInfo): number {
  if (d.state === 'completed') return 1
  return d.total ? Math.min(1, d.received / d.total) : 0
}

/**
 * The downloads button at the bottom-right of the sidebar: just the icon at
 * rest; while something downloads it shows the percentage and fills as it
 * goes (the name is in its tooltip and list). Its list
 * pops up above it, opens by itself when a download starts, and closes on Esc
 * or a click anywhere else (including the page, which blurs this window).
 */
export const DownloadsButton = memo(function DownloadsButton({
  items,
  autoOpen = true,
  alwaysShow = true,
  clickMode = 'popover'
}: {
  items: DownloadInfo[]
  autoOpen?: boolean
  alwaysShow?: boolean
  clickMode?: DownloadsClickMode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const seen = useRef(new Set(items.map((d) => d.id)))

  useEffect(() => {
    const fresh = items.some((d) => !seen.current.has(d.id))
    items.forEach((d) => seen.current.add(d.id))
    if (fresh && autoOpen && clickMode === 'popover') setOpen(true)
  }, [items, autoOpen, clickMode])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [open])

  // Overall progress of what's still downloading.
  const active = items.filter((d) => d.state === 'progressing')
  const total = active.reduce((n, d) => n + d.total, 0)
  const pct = total ? active.reduce((n, d) => n + d.received, 0) / total : 0
  const label = active.length === 1 ? active[0].filename : active.length > 1 ? `${active.length} downloads` : null
  // Floored and capped: 100% wouldn't fit the pill, which collapses on completion anyway.
  const shown = Math.min(99, Math.floor(pct * 100))

  if (!alwaysShow && items.length === 0) return null

  return (
    <div className="downloads-anchor" ref={ref}>
      <button
        className="downloads-pill"
        aria-label="Downloads"
        aria-expanded={clickMode === 'popover' ? open : undefined}
        title={label ? `Downloads · ${label} · ${shown}%` : 'Downloads'}
        data-active={active.length > 0 || undefined}
        data-label={label ? '' : undefined}
        onClick={() => {
          if (clickMode === 'page') {
            setOpen(false)
            void api.openDownloads()
          } else {
            setOpen((o) => !o)
          }
        }}
      >
        <Fill p={pct} state={active.length ? 'progressing' : 'idle'} />
        <IconCircleArrowDown size={16} aria-hidden />
        {label && (
          <span className="downloads-pill-pct">
            {shown}
            <span className="downloads-pill-pct-sym">%</span>
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <m.section
            className="downloads-pop"
            aria-label="Downloads"
            initial={{ opacity: 0, transform: 'scale(0.97)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
          >
            <header className="downloads-head">
              <h2>Downloads</h2>
              {items.length > 0 && <span className="downloads-count">{items.length}</span>}
            </header>
            {items.length === 0 && (
              <p className="downloads-empty">
                <span className="download-glyph" aria-hidden>
                  <IconCircleArrowDown size={16} />
                </span>
                No downloads yet
              </p>
            )}
            <div className="downloads-list">
              {items.slice(0, RECENT).map((d) => {
                const openable = d.state === 'completed' && !d.missing
                const Glyph = openable ? IconFileCheck : d.state === 'progressing' ? IconFileDownload : IconFileX
                const hint =
                  openable
                    ? `Click to open · ${altClickLabel()} to show in ${fileManagerName()}`
                    : d.url
                return (
                  <div
                    key={d.id}
                    className="row download-row download-line"
                    data-state={d.state}
                    data-missing={d.missing || undefined}
                    title={`${d.filename} — ${status(d)}\n${hint}`}
                    onClick={(e) => {
                      if (openable && !e.altKey) void api.openDownload(d.id)
                      else if (!d.missing) void api.revealDownload(d.id)
                    }}
                  >
                    <Fill p={progressOf(d)} state={d.state} />
                    <span className="download-glyph" aria-hidden>
                      <Glyph size={16} />
                    </span>
                    <span className="download-name">{d.filename}</span>
                    {/* The size sits where the close button lands; hover trades one for the other. */}
                    <span className="download-end">
                      <span className="download-brief">{brief(d)}</span>
                      <button
                        className="close-btn"
                        aria-label={d.state === 'progressing' ? 'Cancel download' : 'Remove from list'}
                        title={d.state === 'progressing' ? 'Cancel' : 'Remove from list'}
                        onClick={(e) => {
                          e.stopPropagation()
                          void api.clearDownload(d.id)
                        }}
                      >
                        <IconX size={12} aria-hidden />
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
            <button
              className="row downloads-all"
              onClick={() => {
                setOpen(false)
                void api.openDownloads()
              }}
            >
              <span>See all downloads</span>
              <IconChevronRight size={14} aria-hidden />
            </button>
          </m.section>
        )}
      </AnimatePresence>
    </div>
  )
})
