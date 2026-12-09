import { MotionConfig, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { SearchHit } from '../../shared/types'
import { siteLabel } from '../../shared/url'

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const

type Row = { kind: 'hit'; hit: SearchHit } | { kind: 'web'; text: string; isAddress: boolean }

function looksLikeAddress(q: string): boolean {
  return !/\s/.test(q) && (/^[a-z][a-z0-9+.-]*:\/\//i.test(q) || /^[^/]+\.[a-z]{2,}(\/|:|$)/i.test(q) || /^localhost/i.test(q))
}

/** The ⌘K overlay: search every page in every trail, or open something new. */
export function Palette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [sel, setSel] = useState(0)
  const [activeSpace, setActiveSpace] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const seq = useRef(0)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'palette-open') return
        setQuery('')
        setSel(0)
        setOpen(true)
        void api.ready().then((s) => {
          setActiveSpace(s.activeSpaceId)
          const sp = s.spaces.find((x) => x.id === s.activeSpaceId)
          if (sp) document.documentElement.style.setProperty('--h', String(sp.hue))
        })
        requestAnimationFrame(() => input.current?.focus())
      }),
    []
  )

  useEffect(() => {
    if (!open) return
    const n = ++seq.current
    void api.search(query).then((h) => {
      if (n === seq.current) {
        setHits(h)
        setSel(0)
      }
    })
  }, [query, open])

  const q = query.trim()
  const web: Row | null = q ? { kind: 'web', text: q, isAddress: looksLikeAddress(q) } : null
  const rows: Row[] = [
    ...(web?.kind === 'web' && web.isAddress ? [web] : []),
    ...hits.map((hit): Row => ({ kind: 'hit', hit })),
    ...(web?.kind === 'web' && !web.isAddress ? [web] : [])
  ]

  useEffect(() => {
    list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const close = () => {
    setOpen(false)
    void api.closePalette()
  }

  const choose = (row: Row | undefined, newTrail: boolean) => {
    if (!row) return
    setOpen(false)
    if (row.kind === 'web') void api.openInput(row.text)
    else void api.openResult(row.hit.nodeId, newTrail)
  }

  return (
    <MotionConfig reducedMotion="user">
      {/* No exit animation: the view is detached the moment it closes, and a
          hidden view never finishes animating. */}
      {open && (
          <motion.div
            className="palette-backdrop"
            onMouseDown={(e) => e.target === e.currentTarget && close()}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.12 }}
          >
            <motion.div
              className="palette"
              role="dialog"
              aria-label="Search trails"
              initial={{ opacity: 0, scale: 0.97, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.18, ease }}
            >
              <div className="palette-input-row">
                <SearchGlyph />
                <input
                  ref={input}
                  autoFocus
                  className="palette-input"
                  placeholder="Search your trails, or type an address"
                  value={query}
                  spellCheck={false}
                  autoComplete="off"
                  role="combobox"
                  aria-expanded
                  aria-controls="palette-list"
                  aria-activedescendant={rows.length ? `palette-row-${sel}` : undefined}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      setSel((i) => Math.min(rows.length - 1, i + 1))
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      setSel((i) => Math.max(0, i - 1))
                    } else if (e.key === 'Enter') {
                      e.preventDefault()
                      choose(rows[sel], e.metaKey)
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      close()
                    }
                  }}
                />
              </div>
              <div className="palette-list" id="palette-list" role="listbox" ref={list}>
                {!q && hits.length > 0 && <div className="palette-label">Recent</div>}
                {rows.map((row, i) => (
                  <div
                    key={row.kind === 'hit' ? row.hit.nodeId : 'web'}
                    id={`palette-row-${i}`}
                    data-i={i}
                    role="option"
                    aria-selected={i === sel}
                    className="palette-row"
                    onMouseMove={() => setSel(i)}
                    onClick={(e) => choose(row, e.metaKey)}
                  >
                    {row.kind === 'web' ? (
                      <>
                        <span className="favicon">
                          <SearchGlyph small />
                        </span>
                        <span className="palette-title">
                          {row.isAddress ? `Open ${row.text}` : `Search the web for “${row.text}”`}
                        </span>
                        <span className="palette-meta">new trail</span>
                      </>
                    ) : (
                      <HitRow hit={row.hit} otherSpace={row.hit.spaceId !== activeSpace} />
                    )}
                  </div>
                ))}
                {q && hits.length === 0 && <div className="palette-empty">No pages in your trails match.</div>}
              </div>
              <div className="palette-foot">
                <span>
                  <kbd>↵</kbd> open
                </span>
                <span>
                  <kbd>⌘↵</kbd> in new trail
                </span>
                <span>
                  <kbd>esc</kbd> close
                </span>
              </div>
            </motion.div>
          </motion.div>
      )}
    </MotionConfig>
  )
}

function HitRow({ hit, otherSpace }: { hit: SearchHit; otherSpace: boolean }) {
  const [broken, setBroken] = useState(false)
  const site = siteLabel(hit.url)
  const title = hit.title || site || hit.url
  const trail = hit.trailTitle && hit.trailTitle !== hit.title ? hit.trailTitle : ''
  return (
    <>
      <span className="favicon">
        {hit.favicon && !broken ? (
          <img src={hit.favicon} alt="" onError={() => setBroken(true)} />
        ) : (
          <span>{(site || '?').slice(0, 1).toUpperCase()}</span>
        )}
      </span>
      <span className="palette-title">{title}</span>
      <span className="palette-meta">
        {trail ? `${site} · in ${trail}` : site}
      </span>
      {otherSpace && (
        <span className="palette-space" style={{ '--space-h': hit.spaceHue } as React.CSSProperties}>
          {hit.spaceName}
        </span>
      )}
    </>
  )
}

function SearchGlyph({ small }: { small?: boolean }) {
  const s = small ? 11 : 15
  return (
    <svg width={s} height={s} viewBox="0 0 12 12" aria-hidden className="palette-glyph">
      <circle cx="5.2" cy="5.2" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M7.8 7.8L10.5 10.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}
