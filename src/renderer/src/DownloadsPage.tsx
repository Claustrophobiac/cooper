import { IconFileCheck, IconFileDownload, IconFileX, IconFolderSolid, IconSearch, IconX } from './icons'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { dateBucket } from '../../shared/dates'
import { altClickLabel, fileManagerName } from '../../shared/platform'
import type { DownloadInfo, Snapshot } from '../../shared/types'
import { paintRoot } from './tint'
import { Fill, progressOf, status } from './Downloads'

const api = window.cooper

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function matches(d: DownloadInfo, q: string): boolean {
  const needle = q.toLowerCase()
  return d.filename.toLowerCase().includes(needle) || d.url.toLowerCase().includes(needle)
}

/**
 * Every download, kept between runs: a page of its own that stands where the
 * page does. Grouped by day, searchable; click a finished one to open it.
 */
export function DownloadsPage() {
  const [downloads, setDownloads] = useState<DownloadInfo[] | null>(null)
  const [q, setQ] = useState('')
  const qRef = useRef(q)
  qRef.current = q
  const root = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  /** Focus the search once it has rendered. */
  const pendingSearch = useRef(true)
  const lastSig = useRef<string | null>(null) // An empty list has the signature ''.

  useEffect(() => {
    const take = (snap: Snapshot) => {
      const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId)
      if (sp) paintRoot(sp.hue, snap.prefs.colorway, sp.vivid)
      const sig = snap.downloads.map((d) => `${d.id}:${d.state}:${d.received}:${d.total}:${d.missing ? 1 : 0}`).join('|')
      if (sig !== lastSig.current) {
        lastSig.current = sig
        setDownloads(snap.downloads)
      }
    }
    void api.ready().then(take)
    const offState = api.onState(take)
    const offCmd = api.onCommand((c) => {
      if (c.type !== 'downloads-open') return
      void api.ready().then(take)
      search.current?.focus({ preventScroll: true })
      // Picked again from its row: stay where you were.
      if (!c.fresh) return
      setQ('')
      root.current?.scrollTo({ top: 0 })
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        root.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
    })
    return () => {
      offState()
      offCmd()
    }
  }, [])

  useLayoutEffect(() => {
    if (!downloads || !pendingSearch.current) return
    pendingSearch.current = false
    search.current?.focus({ preventScroll: true })
  }, [downloads])

  useEffect(() => {
    // Esc clears a search first, then closes.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (qRef.current) setQ('')
      else void api.closeDownloads()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!downloads) return null
  const all = downloads
  const shown = q.trim() ? all.filter((d) => matches(d, q.trim())) : all
  const groups = new Map<string, DownloadInfo[]>()
  for (const d of shown) {
    const label = dateBucket(d.startedAt)
    const arr = groups.get(label)
    if (arr) arr.push(d)
    else groups.set(label, [d])
  }
  const clearable = all.some((d) => d.state !== 'progressing')

  return (
    <main className="dlpage" ref={root}>
      <div className="dlpage-inner">
        <header className="dlpage-head">
          <h1>Downloads</h1>
          <span className="dlpage-spacer" />
          <button className="settings-btn" onClick={() => api.openDownloadsFolder()}>
            Open folder
          </button>
          <button className="settings-btn" disabled={!clearable} onClick={() => api.clearAllDownloads()}>
            Clear all
          </button>
        </header>

        {all.length > 0 && (
          <label className="settings-search dlpage-search">
            <IconSearch size={14} aria-hidden />
            <input
              ref={search}
              value={q}
              placeholder="Search downloads"
              spellCheck={false}
              aria-label="Search downloads"
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        )}

        {all.length === 0 && <p className="dlpage-empty">Nothing downloaded yet</p>}
        {all.length > 0 && shown.length === 0 && <p className="dlpage-empty">No downloads match “{q.trim()}”</p>}

        {[...groups].map(([label, list]) => (
          <section key={label} className="dlpage-group" aria-label={label}>
            <h2>{label}</h2>
            <div className="dlpage-rows">
              {list.map((d) => (
                <DownloadRow key={d.id} d={d} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  )
}

function DownloadRow({ d }: { d: DownloadInfo }) {
  const Glyph = d.state === 'completed' && !d.missing ? IconFileCheck : d.state === 'progressing' ? IconFileDownload : IconFileX
  const openable = d.state === 'completed' && !d.missing
  const site = host(d.url)
  return (
    <div
      className="row download-row dlpage-row"
      data-state={d.state}
      data-missing={d.missing || undefined}
      title={openable ? `Click to open · ${altClickLabel()} to show in ${fileManagerName()}` : d.url}
      onClick={(e) => {
        if (openable && !e.altKey) void api.openDownload(d.id)
        else if (!d.missing) void api.revealDownload(d.id)
      }}
    >
      <Fill p={progressOf(d)} state={d.state} />
      <span className="download-glyph" aria-hidden>
        <Glyph size={18} />
      </span>
      <span className="download-text">
        <span className="download-name">{d.filename}</span>
        <span className="download-status">
          {status(d)}
          {site && ` · ${site}`}
        </span>
      </span>
      <span className="dlpage-actions">
        {!d.missing && d.state !== 'cancelled' && (
          <button
            className="icon-btn"
            aria-label={`Show in ${fileManagerName()}`}
            title={`Show in ${fileManagerName()}`}
            onClick={(e) => {
              e.stopPropagation()
              void api.revealDownload(d.id)
            }}
          >
            <IconFolderSolid size={15} aria-hidden />
          </button>
        )}
        <button
          className="icon-btn"
          aria-label={d.state === 'progressing' ? 'Cancel download' : 'Remove from list'}
          title={d.state === 'progressing' ? 'Cancel' : 'Remove from list'}
          onClick={(e) => {
            e.stopPropagation()
            void api.clearDownload(d.id)
          }}
        >
          <IconX size={14} aria-hidden />
        </button>
      </span>
    </div>
  )
}
