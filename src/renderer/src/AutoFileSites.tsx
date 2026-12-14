import { IconPlus, IconX } from '@tabler/icons-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { existingMatches, ruleError, siteDomain } from '../../shared/auto-file'
import type { Folder, Snapshot } from '../../shared/types'
import { Favicon } from './Favicon'

export function AutoFileSites({ folder, snapshot, width, onClose }: {
  folder: Folder
  snapshot: Snapshot
  width: number
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [domains, setDomains] = useState(folder.domains ?? [])
  const [draft, setDraft] = useState('')
  const [move, setMove] = useState(false)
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
      const host = siteDomain(page.url)?.replace(/^www\./, '')
      if (host && !result.get(host)) result.set(host, page.favicon)
    }
    return result
  }, [paths, pins])
  const suggestions = [...sites.keys()].filter(d =>
    !domains.includes(d) && d.includes(draft.trim().toLowerCase()) && !ruleError([d], folders, folder)
  ).slice(0, 4)
  const pending = draft.trim().split(/[\s,]+/).filter(Boolean).map(d => siteDomain(d) ?? '')
  const next = [...new Set([...domains, ...pending])]
  const problem = ruleError(next, folders, folder)
  const count = existingMatches(paths, folders, { ...folder, domains: problem ? domains : next }).length

  function add(values: string[]) {
    const issue = ruleError(values, folders, folder)
    if (issue) return setError(issue)
    setDomains([...new Set([...domains, ...values])])
    setDraft('')
    setError('')
    input.current?.focus()
  }

  async function save() {
    if (problem) return setError(problem)
    setSaving(true)
    try {
      const issue = await window.cooper.saveFolderDomains(folder.id, next, move && count > 0)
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
      <strong id="auto-file-heading">Auto-file Sites</strong>
      <p>New Paths starting on these sites or their subdomains go to <b>{folder.name}</b>.</p>
      <div className="auto-file-entry">
        <input ref={input} className="icon-picker-input" aria-label="Domain or URL" placeholder="github.com"
          spellCheck={false} value={draft} onChange={e => { setDraft(e.target.value); setError('') }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add(pending)
            }
          }} />
        <button aria-label="Add sites" disabled={!pending.length} onClick={() => add(pending)}><IconPlus size={15} /></button>
      </div>
      {error && <div role="alert">{error}</div>}
      {!!domains.length && <div className="auto-file-chips">
        {domains.map(d => (
          <button key={d} aria-label={'Remove ' + d} onClick={() => {
            setDomains(domains.filter(domain => domain !== d))
            setError('')
          }}>
            <Favicon src={sites.get(d) ?? null} url={'https://' + d} loading={false} />
            <span>{d}</span><IconX size={12} />
          </button>
        ))}
      </div>}
      {!!suggestions.length && <div className="auto-file-suggestions">
        <div className="icon-picker-label">Open sites</div>
        {suggestions.map(d => (
          <button key={d} onClick={() => add([d])}>
            <Favicon src={sites.get(d) ?? null} url={'https://' + d} loading={false} />
            <span>{d}</span><IconPlus size={13} />
          </button>
        ))}
      </div>}
      <label><input type="checkbox" disabled={!count} checked={move && count > 0}
        onChange={e => setMove(e.target.checked)} />Move existing matches ({count})</label>
      <div className="auto-file-actions">
        <button onClick={onClose}>Cancel</button>
        <button disabled={saving} onClick={save}>Save</button>
      </div>
    </dialog>
  )
}
