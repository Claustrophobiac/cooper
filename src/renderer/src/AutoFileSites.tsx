import { IconCheck, IconCornerDownLeft, IconSearch } from '@tabler/icons-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { existingMatches, ruleError, siteDomain } from '../../shared/auto-file'
import type { Folder, Snapshot } from '../../shared/types'
import { Favicon } from './Favicon'

type Row = { kind: 'add' | 'site'; domain: string }

const bare = (url: string) => siteDomain(url)?.replace(/^www\./, '') ?? null
const covers = (host: string, domain: string) => host === domain || host.endsWith('.' + domain)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function AutoFileSites({ folder, snapshot, width, onClose }: {
  folder: Folder
  snapshot: Snapshot
  width: number
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const initial = useMemo(() => folder.domains ?? [], [folder.domains])
  const [domains, setDomains] = useState(initial)
  // Sites typed in or already filed keep their place at the top; checking never reorders.
  const [listed, setListed] = useState(initial)
  const [draft, setDraft] = useState('')
  const [active, setActive] = useState(0)
  const [move, setMove] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { paths, folders, pins } = snapshot
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    input.current?.focus()
    const sidebar = el.closest('.sidebar')
    const align = () => {
      const sb = sidebar?.getBoundingClientRect()
      const left = Math.round((sb ? sb.left : 0) + 8)
      const maxWidth = Math.max(160, Math.floor((sb ? sb.width : width) - 16))
      el.style.left = `${left}px`
      el.style.width = `${maxWidth}px`
      const row = document.querySelector(`[data-folder-id="${CSS.escape(folder.id)}"]`)
      const rect = row?.getBoundingClientRect()
      const minTop = (sb ? sb.top : 0) + 8
      const maxBottom = (sb ? sb.bottom : window.innerHeight) - 8
      const top = rect ? rect.bottom + 4 : minTop + 52
      el.style.top = Math.max(minTop, Math.min(top, maxBottom - el.offsetHeight)) + 'px'
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(el)
    if (sidebar) observer.observe(sidebar)
    window.addEventListener('resize', align)
    return () => {
      window.removeEventListener('resize', align)
      observer.disconnect()
      el.close()
    }
  }, [folder.id, width])

  const sites = useMemo(() => {
    const result = new Map<string, string | null>()
    for (const page of [...paths.flatMap(p => p.nodes), ...pins]) {
      if (!/^https?:\/\//i.test(page.url)) continue
      const host = bare(page.url)
      if (host && !result.get(host)) result.set(host, page.favicon)
    }
    return result
  }, [paths, pins])
  const roots = useMemo(() => paths
    .filter(p => p.spaceId === folder.spaceId)
    .map(p => bare(p.nodes.find(n => !n.parentId)?.url ?? ''))
    .filter((h): h is string => !!h), [paths, folder.spaceId])
  const owner = (d: string) =>
    folders.find(f => f.id !== folder.id && f.spaceId === folder.spaceId && f.domains?.includes(d))

  const query = draft.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '')
  const order = [...listed, ...[...sites.keys()].filter(d => !listed.includes(d))]
  const typed = siteDomain(draft)?.replace(/^www\./, '')
  const rows: Row[] = [
    ...(typed && !order.includes(typed) ? [{ kind: 'add' as const, domain: typed }] : []),
    ...order.filter(d => d.includes(query)).map(domain => ({ kind: 'site' as const, domain }))
  ]
  const current = Math.min(active, rows.length - 1)

  const matches = existingMatches(paths, folders, { ...folder, domains })
  const changed = domains.length !== initial.length || domains.some(d => !initial.includes(d))
  const matchedSites = domains.filter(d => matches.some(p => {
    const host = bare(p.nodes.find(n => !n.parentId)?.url ?? '')
    return host && covers(host, d)
  }))

  function pick(row: Row | undefined) {
    if (!row || owner(row.domain)) return
    if (row.kind === 'add') {
      const issue = ruleError([row.domain], folders, folder)
      if (issue) return setError(issue)
      setListed([row.domain, ...listed])
      setDomains([...domains, row.domain])
      setDraft('')
      setActive(0)
    } else {
      setDomains(domains.includes(row.domain)
        ? domains.filter(d => d !== row.domain)
        : [...domains, row.domain])
    }
    setError('')
    input.current?.focus()
  }

  function step(delta: number) {
    const next = Math.max(0, Math.min(current + delta, rows.length - 1))
    setActive(next)
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  async function save() {
    const problem = ruleError(domains, folders, folder)
    if (problem) return setError(problem)
    setSaving(true)
    try {
      const issue = await window.cooper.saveFolderDomains(folder.id, domains, move && matches.length > 0)
      if (issue) setError(issue)
      else onClose()
    } catch {
      setError('Could not save sites. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="auto-file" aria-labelledby="auto-file-heading"
      style={{ width: width - 16 }} onCancel={onClose}
      onPointerDown={e => {
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose()
      }}>
      <header className="auto-file-head">
        <strong id="auto-file-heading">Auto-file into {folder.name}</strong>
        <p>New Paths that start on a checked site, or its subdomains, land here.</p>
      </header>
      <label className="auto-file-search">
        <IconSearch size={13} />
        <input ref={input} aria-label="Search or add a site" placeholder="Search or add a site"
          aria-controls="auto-file-list" spellCheck={false} value={draft}
          onChange={e => { setDraft(e.target.value); setActive(0); setError('') }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
            else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (rows.length) pick(rows[current])
              else if (draft.trim()) setError('Enter a valid domain, like github.com.')
            }
          }} />
      </label>
      {error && <div className="auto-file-error" role="alert">{error}</div>}
      <div ref={list} id="auto-file-list" className="auto-file-list" role="listbox"
        aria-multiselectable="true" aria-label="Sites">
        {rows.map((row, i) => {
          const elsewhere = row.kind === 'site' ? owner(row.domain) : undefined
          const count = roots.filter(h => covers(h, row.domain)).length
          return (
            <button key={row.kind + row.domain} type="button" role="option" data-index={i}
              data-active={i === current || undefined} data-add={row.kind === 'add' || undefined}
              aria-selected={row.kind === 'site' && domains.includes(row.domain)}
              aria-disabled={!!elsewhere || undefined}
              onPointerMove={() => i !== current && setActive(i)}
              onClick={() => { setActive(i); pick(row) }}>
              <Favicon src={sites.get(row.domain) ?? null} url={'https://' + row.domain} loading={false} />
              {row.kind === 'add'
                ? <span className="auto-file-domain">Add <b>{row.domain}</b></span>
                : <span className="auto-file-domain">{row.domain}</span>}
              {row.kind === 'add'
                ? <span className="auto-file-key"><IconCornerDownLeft size={11} /></span>
                : <>
                    <span className="auto-file-meta">
                      {elsewhere ? 'In ' + elsewhere.name : count ? plural(count, 'Path') : ''}
                    </span>
                    {!elsewhere && <span className="auto-file-box"><IconCheck size={12} stroke={2.5} /></span>}
                  </>}
            </button>
          )
        })}
        {!rows.length && <div className="auto-file-empty">
          No open sites match.<br />Type a full domain, like <b>github.com</b>.
        </div>}
      </div>
      <footer className="auto-file-foot">
        {matches.length > 0 && (
          <button type="button" className="auto-file-move" role="switch" aria-checked={move}
            onClick={() => setMove(!move)}>
            <span>
              Move {plural(matches.length, 'open Path')} here now
              <small>{matchedSites.join(', ')}</small>
            </span>
            <span className="auto-file-switch" data-on={move || undefined} />
          </button>
        )}
        <div className="auto-file-actions">
          <span>{plural(domains.length, 'site')}</span>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" disabled={saving || (!changed && !(move && matches.length))} onClick={save}>Save</button>
        </div>
      </footer>
    </dialog>
  )
}
