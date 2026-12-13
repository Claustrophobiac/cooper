import { IconSearch } from '@tabler/icons-react'
import { LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { memo, useEffect, useRef, useState } from 'react'
import type { SearchEngineId, SiteShortcut } from '../../shared/settings'
import type { SearchHit } from '../../shared/types'
import { hasPrimaryMod, isMac } from '../../shared/platform'
import { matchSiteShortcut, siteLabel } from '../../shared/url'
import { ShortcutHint } from './ShortcutHint'
import { paintRoot } from './tint'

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
  const [siteShortcuts, setSiteShortcuts] = useState<SiteShortcut[]>([])
  const [shiftEngine, setShiftEngine] = useState<SearchEngineId | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const seq = useRef(0)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'palette-open') return
        if (c.hue !== undefined) paintRoot(c.hue, c.colorway, c.vivid)
        setQuery('')
        setSel(0)
        setOpen(true)
        void api.ready().then((s) => {
          document.documentElement.toggleAttribute('data-high-contrast', s.prefs.highContrastText)
          setActiveSpace(s.activeSpaceId)
          setSiteShortcuts(s.prefs.siteShortcuts)
          setShiftEngine(s.prefs.shiftReturnEngine)
          if (c.hue === undefined) {
            const sp = s.spaces.find((x) => x.id === s.activeSpaceId)
            if (sp) paintRoot(sp.hue, s.prefs.colorway, sp.vivid)
          }
        })
        requestAnimationFrame(() => input.current?.focus())
      }),
    []
  )

  useEffect(() => {
    if (!open) return
    const n = ++seq.current
    const run = () => {
      void api.search(query).then((h) => {
        if (n === seq.current) {
          setHits(h)
          setSel(0)
        }
      })
    }
    if (!query) {
      run()
      return
    }
    const timer = setTimeout(run, 60)
    return () => clearTimeout(timer)
  }, [query, open])

  const q = query.trim()
  const shortcutHit = matchSiteShortcut(q, siteShortcuts)
  const web: Row | null = q ? { kind: 'web', text: q, isAddress: !shortcutHit && looksLikeAddress(q) } : null
  const rows: Row[] = [
    ...(web?.kind === 'web' && (web.isAddress || shortcutHit) ? [web] : []),
    ...hits.map((hit): Row => ({ kind: 'hit', hit })),
    ...(web?.kind === 'web' && !web.isAddress && !shortcutHit ? [web] : [])
  ]

  useEffect(() => {
    list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const close = () => {
    setOpen(false)
    void api.closePalette()
  }

  const choose = (row: Row | undefined, newTrail: boolean, altEngine?: SearchEngineId) => {
    if (!row) return
    setOpen(false)
    if (row.kind === 'web') void api.openInput(row.text, altEngine)
    else void api.openResult(row.hit.nodeId, newTrail)
  }

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        {/* No exit animation: the view is detached the moment it closes, and a
            hidden view never finishes animating. */}
        {open && (
            <m.div
              className="palette-backdrop"
              onMouseDown={(e) => e.target === e.currentTarget && close()}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.12 }}
            >
              <m.div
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
                  placeholder="Search trails or type an address"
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
                      if (e.shiftKey && shiftEngine && q) {
                        setOpen(false)
                        void api.openInput(q, shiftEngine)
                      } else {
                        choose(rows[sel], hasPrimaryMod(e))
                      }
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
                    onPointerEnter={() => setSel(i)}
                    onClick={(e) => choose(row, hasPrimaryMod(e))}
                  >
                    {row.kind === 'web' ? (
                      <>
                        <span className="favicon">
                          <SearchGlyph small />
                        </span>
                        <span className="palette-title">
                          {shortcutHit
                            ? `Search ${shortcutHit.shortcut.name} for “${shortcutHit.query}”`
                            : row.isAddress
                              ? `Open ${row.text}`
                              : `Search the web for “${row.text}”`}
                        </span>
                        <span className="palette-meta">new trail</span>
                      </>
                    ) : (
                      <HitRow
                        hit={row.hit}
                        otherSpace={Boolean(row.hit.spaceName && row.hit.spaceId !== activeSpace)}
                        query={q}
                      />
                    )}
                  </div>
                ))}
                {q && hits.length === 0 && <div className="palette-empty">No pages in your trails match.</div>}
              </div>
              <div className="palette-foot">
                <ShortcutHint keys={isMac() ? ['↵'] : ['Enter']} label="open" />
                <ShortcutHint keys={isMac() ? ['⌘', '↵'] : ['Ctrl', 'Enter']} label="in new trail" />
                <ShortcutHint keys={[isMac() ? 'esc' : 'Esc']} label="close" />
              </div>
              </m.div>
            </m.div>
        )}
      </MotionConfig>
    </LazyMotion>
  )
}

const HitRow = memo(function HitRow({ hit, otherSpace, query }: { hit: SearchHit; otherSpace: boolean; query: string }) {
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
      <span className="palette-title">
        <Highlight text={title} query={query} />
      </span>
      <span className="palette-meta">
        {hit.source === 'history'
          ? `${site} · ${hit.trailTitle || 'History'}`
          : trail
            ? `${site} · in ${trail}`
            : site}
      </span>
      {otherSpace && (
        <span className="palette-space" style={{ '--space-h': hit.spaceHue } as React.CSSProperties}>
          {hit.spaceName}
        </span>
      )}
    </>
  )
})

/** The text with the first match of the query marked. */
function Highlight({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  )
}

function SearchGlyph({ small }: { small?: boolean }) {
  return <IconSearch className="palette-glyph" size={small ? 13 : 15} stroke={2} aria-hidden />
}
