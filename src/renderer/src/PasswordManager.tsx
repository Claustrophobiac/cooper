import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  IconArrowUpRight,
  IconChevronRight,
  IconCopy,
  IconDots,
  IconEye,
  IconEyeOff,
  IconFileExport,
  IconFileImport,
  IconKey,
  IconLock,
  IconPencil,
  IconPlus,
  IconRestore,
  IconSearch,
  IconShieldCheck,
  IconStar,
  IconWand,
  IconX
} from './icons'
import { Favicon } from './Favicon'
import type {
  PasswordVaultStatus,
  SavedPasswordSummary,
  SavePasswordInput,
  Section,
  Space,
  VaultChange
} from '../../shared/types'
import './passwords.css'

const api = window.cooper
const filters = ['All', 'Favorites', 'Security', 'Deleted'] as const
type Props = {
  status: PasswordVaultStatus | null
  paused?: boolean
  spaces: Space[]
  sections: Section[]
  onRefreshStatus: () => Promise<void>
}

export function PasswordPrompt() {
  const [prompt, setPrompt] = useState<Awaited<ReturnType<typeof api.passwordPrompt>>>(null)
  const [user, setUser] = useState('')
  const [leaving, setLeaving] = useState(false)
  const answered = useRef(false)
  const card = useRef<HTMLFormElement>(null)
  useEffect(() => {
    void api.passwordPrompt().then((p) => {
      setPrompt(p)
      setUser(p?.username ?? '')
    })
  }, [])
  useEffect(() => {
    const el = card.current
    if (!el) return
    // The card plus its 10px margins. A long address makes it taller.
    const observer = new ResizeObserver(() => void api.passwordPromptHeight(el.offsetHeight + 20).catch(() => {}))
    observer.observe(el)
    return () => observer.disconnect()
  }, [prompt])
  if (!prompt) return null
  const answer = (choice: 'save' | 'never' | 'cancel') => {
    if (answered.current) return
    answered.current = true
    setLeaving(true)
    // Answering closes this view, so let the exit play first.
    setTimeout(() => {
      void api.answerPasswordPrompt(choice, user).catch(() => {
        answered.current = false
        setLeaving(false)
      })
    }, 120)
  }
  const verb = prompt.update ? 'Update' : 'Save'
  return (
    <form
      ref={card}
      className="vault bubble"
      aria-label={`${verb} password`}
      data-leaving={leaving || undefined}
      onSubmit={(e) => {
        e.preventDefault()
        answer('save')
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') answer('cancel')
      }}
    >
      <header>
        <Favicon src={prompt.favicon} url={prompt.origin} loading={false} />
        <div>
          <h2>{verb} password?</h2>
          <p>{new URL(prompt.origin).host.replace(/^www\./, '')}</p>
        </div>
      </header>
      <div className="bubble-fields">
        <label>
          <span>Username</span>
          <input value={user} spellCheck={false} placeholder="None" onChange={(e) => setUser(e.target.value)} />
        </label>
        <div>
          <span>Password</span>
          <span className="bubble-dots" role="img" aria-label="Hidden">
            ••••••••••
          </span>
        </div>
      </div>
      <footer>
        <button type="button" className="bubble-never" onClick={() => answer('never')}>
          Never for this site
        </button>
        <button type="button" className="settings-btn" onClick={() => answer('cancel')}>
          Not now
        </button>
        <button type="submit" className="settings-btn settings-btn-primary">
          {verb}
        </button>
      </footer>
    </form>
  )
}

export function PasswordManager(props: Props) {
  const [rows, setRows] = useState<SavedPasswordSummary[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(() => {
    const off = api.onCommand((c) => {
      if (c.type === 'vault-locked') {
        generation.current++
        setRows(null)
        setError('')
      }
    })
    return () => {
      off()
      generation.current++
    }
  }, [])
  async function open() {
    const stamp = generation.current
    setBusy(true)
    try {
      const entries = await api.unlockPasswords()
      if (stamp !== generation.current) return
      if (!entries) return setError('Couldn’t verify your identity. Check device authentication and try again.')
      setRows(entries)
      setError('')
      await props.onRefreshStatus()
    } catch {
      setError('Couldn’t open secure storage. Try again after unlocking your device.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <span className="settings-row-label">Cooper Passwords</span>
        <span className="settings-row-hint" role="status">
          {error ||
            (props.status?.encryptionAvailable === false
              ? 'Secure storage unavailable. Saving and filling are disabled.'
              : props.paused
                ? 'Extension in use. Your local vault is still available.'
                : 'Stored on this device. Unlock to view your logins.')}
        </span>
      </div>
      <button className="settings-btn settings-btn-icon" disabled={busy} onClick={() => void open()}>
        <IconLock size={14} />
        {busy ? 'Verifying…' : 'Open passwords'}
      </button>
      {rows && (
        <Vault
          {...props}
          initial={rows}
          close={() => {
            setRows(null)
            void api.lockPasswords()
          }}
        />
      )}
    </div>
  )
}

/** Rough client-side strength for the password being typed (0–4). The vault's
    own weak/reused checks still run in the main process on save. */
function strength(p: string) {
  let s = 0
  if (p.length >= 10) s++
  if (p.length >= 14) s++
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(p)).length
  if (classes >= 3) s++
  if (classes === 4 && p.length >= 12) s++
  return s
}
const STRENGTH = ['Weak', 'Weak', 'Fair', 'Good', 'Strong']
const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)

function Tile({ entry, icon, size }: { entry: SavedPasswordSummary; icon?: string; size: number }) {
  return (
    <span
      className="pm-tile"
      data-icon={icon ? '' : undefined}
      style={{ '--th': hue(entry.host), width: size, height: size, borderRadius: size >= 40 ? 'var(--radius-lg)' : 'var(--radius-md)', fontSize: Math.round(size * 0.42) } as CSSProperties}
    >
      {icon ? <img src={icon} alt="" /> : entry.host[0].toUpperCase()}
    </span>
  )
}

function Meter({ score }: { score: number }) {
  return (
    <span className="pm-meter" data-s={score} title={STRENGTH[score]}>
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}

function Vault({
  initial,
  close,
  spaces,
  sections,
  status
}: Props & { initial: SavedPasswordSummary[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState(initial)
  const [icons, setIcons] = useState(new Map<string, string>())
  useEffect(() => {
    // Only reuse local image data, never contact sites to populate the vault.
    void api.ready().then((snapshot) => {
      const found = new Map<string, string>()
      for (const page of [...snapshot.paths.flatMap((p) => p.nodes), ...snapshot.pins]) {
        if (!page.favicon || !/^data:image\/(png|webp|jpeg|x-icon);base64,/i.test(page.favicon)) continue
        if (URL.canParse(page.url)) found.set(new URL(page.url).origin, page.favicon)
      }
      setIcons(found)
    })
  }, [])
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [query, setQuery] = useState('')
  const [id, setId] = useState('')
  const [secret, setSecret] = useState<{ id: string; value: string; index?: number }>()
  const [draft, setDraft] = useState<SavePasswordInput>()
  const [linked, setLinked] = useState('')
  const [mode, setMode] = useState<'random' | 'letters' | 'phrase'>('random')
  const [length, setLength] = useState(20)
  const [backup, setBackup] = useState<'backup' | 'restore'>()
  const [phrase, setPhrase] = useState('')
  const [repeat, setRepeat] = useState('')
  const [message, setMessage] = useState('')
  /** Stays in the toast while it fades out, so the pill doesn't collapse. */
  const lastMessage = useRef('')
  if (message) lastMessage.current = message
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<VaultChange>()
  const [shown, setShown] = useState(false)
  const [menu, setMenu] = useState(false)
  const [history, setHistory] = useState(false)
  const visible = rows.filter((e) => {
    if (!!e.deletedAt !== (filter === 'Deleted')) return false
    if (filter === 'Favorites' && !e.favorite) return false
    if (filter === 'Security' && !(e.weak || e.reused)) return false
    return [e.origin, e.username, e.notes].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  const current = visible.find((e) => e.id === id) ?? visible[0]
  const scopes = spaces.flatMap((p) => [
    { id: 'profile:' + p.id, name: p.name + ' · Entire profile' },
    ...sections.filter((s) => s.spaceId === p.id).map((s) => ({ id: 'section:' + s.id, name: p.name + ' / ' + s.name }))
  ])
  const weak = rows.filter((e) => !e.deletedAt && e.weak).length
  const reused = rows.filter((e) => !e.deletedAt && e.reused).length
  const issues = rows.filter((e) => !e.deletedAt && (e.weak || e.reused)).length
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    search.current?.focus()
    const hide = () => {
      setSecret(undefined)
      setShown(false)
    }
    window.addEventListener('blur', hide)
    return () => {
      el.close()
      window.removeEventListener('blur', hide)
    }
  }, [])
  useEffect(() => {
    if (!secret && !shown) return
    const timer = setTimeout(() => {
      setSecret(undefined)
      setShown(false)
    }, 15000)
    return () => clearTimeout(timer)
  }, [secret, shown])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(timer)
  }, [message])
  function reset() {
    setDraft(undefined)
    setBackup(undefined)
    setPhrase('')
    setRepeat('')
    setLinked('')
    setSecret(undefined)
    setConfirm(undefined)
    setMessage('')
    setShown(false)
    setMenu(false)
  }
  function select(next: string) {
    reset()
    setHistory(false)
    setId(next)
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setSecret(undefined)
    setShown(false)
    try {
      await task()
    } catch {
      setMessage(
        backup === 'restore'
          ? 'Couldn’t restore. Check the passphrase and backup file.'
          : backup === 'backup'
            ? 'Couldn’t save. Choose a new file name and check device access.'
            : 'Couldn’t complete that action. Check device verification and account details.'
      )
    } finally {
      setBusy(false)
    }
  }
  function change(action: VaultChange) {
    if (!current) return
    if (['erase', 'clearHistory'].includes(action) && confirm !== action) return setConfirm(action)
    void run(async () => {
      setRows(await api.changePasswordEntry(current.id, action))
      reset()
      if (action === 'clearHistory') setHistory(false)
    })
  }
  function reveal(index?: number) {
    if (secret?.id === current.id && secret.index === index) return setSecret(undefined)
    void run(async () => {
      const value = await api.revealPassword(current.id, index)
      if (!value) setMessage('Couldn’t verify it’s you. Password still hidden.')
      else if (!document.hasFocus()) setMessage('Password hidden. Cooper wasn’t in front.')
      else setSecret({ id: current.id, value, index })
    })
  }
  function edit(e?: SavedPasswordSummary) {
    reset()
    setLinked(e?.related?.join(', ') ?? '')
    setDraft({
      id: e?.id,
      url: e?.origin ?? '',
      username: e?.username ?? '',
      password: '',
      notes: e?.notes ?? '',
      scope: e?.scope ?? ''
    })
  }
  async function save() {
    if (!draft) return
    const related = linked
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => {
        const url = new URL(x.includes('://') ? x : 'https://' + x)
        if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
          throw new Error()
        return url.origin
      })
    const updated = await api.savePassword({ ...draft, related })
    setRows(updated)
    reset()
    setFilter('All')
    setQuery('')
    setId(draft.id ?? updated.find((e) => !rows.some((x) => x.id === e.id))?.id ?? '')
    setMessage(draft.id ? 'Changes saved' : 'Password saved')
  }
  async function generate(next = mode) {
    if (!draft) return
    const password = await api.generatePassword(length, next)
    setDraft({ ...draft, password })
    setShown(true)
  }
  const visibleSecret = current && secret?.id === current.id ? secret : undefined
  const scopeName = (scope?: string) =>
    scope ? (scopes.find((s) => s.id === scope)?.name ?? 'Unavailable Space') : 'All profiles and Spaces'
  const draftScore = strength(draft?.password ?? '')

  let body: ReactNode
  if (backup) {
    body = (
      <div className="pm-pane">
        <h2>{backup === 'backup' ? 'Encrypted backup' : 'Restore backup'}</h2>
        <p className="pm-lede">
          {backup === 'backup'
            ? 'Includes password history and recently deleted accounts. Use a separate passphrase of at least 14 characters. Cooper can’t recover it.'
            : 'Enter the backup’s passphrase, then choose the file. Accounts you already have are kept.'}
        </p>
        <div className="settings-group-rows">
          <label className="pm-frow">
            <span>Passphrase</span>
            <input
              className="pm-field"
              type="password"
              autoFocus
              placeholder="At least 14 characters"
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
            />
          </label>
          {backup === 'backup' && (
            <label className="pm-frow">
              <span>Confirm</span>
              <input className="pm-field" type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </label>
          )}
        </div>
        <footer className="pm-actions pm-actions-end">
          <button className="settings-btn pm-quiet" onClick={reset}>
            Cancel
          </button>
          <button
            className="settings-btn settings-btn-primary"
            disabled={phrase.length < 14 || (backup === 'backup' && repeat !== phrase)}
            onClick={() =>
              void run(async () => {
                const result = await api.passwordBackup(backup, phrase)
                reset()
                setMessage(result)
                if (backup === 'restore' && result.startsWith('Restored')) setRows((await api.unlockPasswords()) ?? [])
              })
            }
          >
            Choose file…
          </button>
        </footer>
      </div>
    )
  } else if (draft) {
    const editing = rows.find((e) => e.id === draft.id)
    body = (
      <div className="pm-pane">
        <h2>{editing ? 'Edit ' + editing.host : 'New password'}</h2>
        <section className="pm-group">
          <h3>Login</h3>
          <div className="settings-group-rows">
            <label className="pm-frow">
              <span>Website</span>
              <input
                className="pm-field"
                autoFocus={!editing}
                value={draft.url}
                placeholder="https://example.com"
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
              />
            </label>
            <label className="pm-frow">
              <span>Username</span>
              <input
                className="pm-field"
                value={draft.username}
                placeholder="Email or username"
                onChange={(e) => setDraft({ ...draft, username: e.target.value })}
              />
            </label>
            <div className="pm-frow">
              <label htmlFor="pm-password">Password</label>
              <input
                id="pm-password"
                className="pm-field pm-mono"
                type={shown ? 'text' : 'password'}
                autoFocus={!!editing}
                value={draft.password}
                placeholder={draft.id ? 'Leave blank to keep current password' : ''}
                onChange={(e) => setDraft({ ...draft, password: e.target.value })}
              />
              <button
                className="icon-btn pm-icon"
                aria-label={shown ? 'Hide password' : 'Show password'}
                onClick={() => setShown(!shown)}
              >
                {shown ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              </button>
              <button
                className="icon-btn pm-icon"
                aria-label="Generate password"
                title="Generate password"
                onClick={() => void run(generate)}
              >
                <IconWand size={15} />
              </button>
            </div>
            <div className="pm-frow">
              <span>Generator</span>
              <div className="pm-seg" role="group" aria-label="Generator type">
                {(
                  [
                    ['random', 'Random'],
                    ['letters', 'Letters & digits'],
                    ['phrase', 'Passphrase']
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={mode === value}
                    onClick={() => {
                      setMode(value)
                      void run(() => generate(value))
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mode !== 'phrase' && (
                <input
                  className="pm-field pm-length"
                  aria-label="Length"
                  type="number"
                  min={12}
                  max={64}
                  value={length}
                  onChange={(e) => setLength(Number(e.target.value))}
                />
              )}
            </div>
            {!!draft.password && (
              <div className="pm-frow">
                <span>Strength</span>
                <Meter score={draftScore} />
                <span className="pm-muted">{STRENGTH[draftScore]}</span>
              </div>
            )}
          </div>
        </section>
        <section className="pm-group">
          <h3>Autofill</h3>
          <div className="settings-group-rows">
            <label className="pm-frow">
              <span>Autofill in</span>
              <select value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })}>
                <option value="">All profiles and Spaces</option>
                {scopes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                {draft.scope && !scopes.some((s) => s.id === draft.scope) && (
                  <option value={draft.scope}>Unavailable Space</option>
                )}
              </select>
            </label>
            <label className="pm-frow">
              <span>Also fill on</span>
              <input
                className="pm-field"
                placeholder="login.example.com, app.example.com"
                value={linked}
                onChange={(e) => setLinked(e.target.value)}
              />
            </label>
            <label className="pm-frow pm-frow-tall">
              <span>Notes</span>
              <textarea
                className="pm-field"
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </label>
          </div>
        </section>
        <footer className="pm-actions pm-actions-end">
          <button className="settings-btn pm-quiet" onClick={reset}>
            Cancel
          </button>
          <button
            className="settings-btn settings-btn-primary"
            disabled={!draft.url.trim() || (!draft.id && !draft.password)}
            onClick={() => void run(save)}
          >
            Save
          </button>
        </footer>
      </div>
    )
  } else if (!current) {
    body = (
      <div className="pm-blank">
        <IconKey size={22} />
        <h2>{filter === 'Security' ? 'No flagged accounts' : 'No account selected'}</h2>
        <p>
          {filter === 'Security'
            ? 'Checks for weak and reused passwords run on this device.'
            : 'Add a login, import a CSV or restore an encrypted backup.'}
        </p>
      </div>
    )
  } else if (current.deletedAt) {
    body = (
      <div className="pm-detail" key={current.id}>
        <div className="pm-hero">
          <Tile entry={current} icon={icons.get(current.origin)} size={40} />
          <div>
            <h1>{current.host}</h1>
            <p>{current.username || 'No username'}</p>
          </div>
        </div>
        <div className="settings-group-rows">
          <div className="pm-row">
            <div className="pm-row-text">
              <b>Deleted {new Date(current.deletedAt).toLocaleDateString()}</b>
              <small>Removed for good after 30 days, on the next unlock.</small>
            </div>
            <button className="settings-btn" onClick={() => change('restore')}>
              Restore
            </button>
          </div>
        </div>
        <footer className="pm-actions">
          <button className="settings-btn pm-danger" onClick={() => change('erase')}>
            {confirm === 'erase' ? 'Confirm permanent deletion' : 'Delete permanently'}
          </button>
        </footer>
      </div>
    )
  } else {
    const issue = current.weak && current.reused ? 'Weak and reused' : current.weak ? 'Weak password' : 'Reused password'
    body = (
      <div className="pm-detail" key={current.id}>
        <div className="pm-hero">
          <Tile entry={current} icon={icons.get(current.origin)} size={40} />
          <div>
            <h1>{current.host}</h1>
            <p className="pm-select">{current.origin}</p>
          </div>
          <button
            className="icon-btn pm-icon pm-star"
            aria-label="Favorite"
            aria-pressed={!!current.favorite}
            onClick={() => change('favorite')}
          >
            <IconStar size={16} />
          </button>
        </div>
        <section className="pm-group">
          <h3>Login</h3>
          <div className="settings-group-rows">
            <div className="pm-row">
              <span className="pm-label">Username</span>
              <span className="pm-value pm-select">{current.username || 'None'}</span>
              {!!current.username && (
                <button
                  className="icon-btn pm-icon"
                  aria-label="Copy username"
                  title="Copy username"
                  onClick={() =>
                    void navigator.clipboard.writeText(current.username).then(
                      () => setMessage('Username copied'),
                      () => setMessage('Copy canceled')
                    )
                  }
                >
                  <IconCopy size={15} />
                </button>
              )}
            </div>
            <div className="pm-row">
              <span className="pm-label">Password</span>
              <code className="pm-value" data-hidden={visibleSecret?.index === undefined && visibleSecret ? undefined : ''}>
                {visibleSecret?.index === undefined && visibleSecret ? visibleSecret.value : '••••••••••••'}
              </code>
              <button
                className="icon-btn pm-icon"
                aria-label={visibleSecret?.index === undefined && visibleSecret ? 'Hide password' : 'Show password'}
                onClick={() => reveal()}
              >
                {visibleSecret?.index === undefined && visibleSecret ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              </button>
              <button
                className="icon-btn pm-icon"
                aria-label="Copy password"
                title="Copy password"
                onClick={() =>
                  void run(async () =>
                    setMessage(
                      (await api.copyPassword(current.id)) ? 'Password copied · clears in 30 seconds' : 'Copy canceled'
                    )
                  )
                }
              >
                <IconCopy size={15} />
              </button>
            </div>
            {(current.weak || current.reused) && (
              <div className="pm-row pm-issue">
                <div className="pm-row-text">
                  <b>{issue}</b>
                  <small>
                    {[
                      current.weak && 'Easy to guess. A generated password is safer.',
                      current.reused && 'Also used for another saved account.'
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  </small>
                </div>
                {current.origin.startsWith('https://') && (
                  <button
                    className="settings-btn settings-btn-icon"
                    onClick={() => {
                      close()
                      void api.openInput(current.origin + '/.well-known/change-password')
                    }}
                  >
                    Change password <IconArrowUpRight size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
        <section className="pm-group">
          <h3>Autofill</h3>
          <div className="settings-group-rows">
            <div className="pm-row">
              <span className="pm-label">Fills in</span>
              <span className="pm-value">{scopeName(current.scope)}</span>
            </div>
            {!!current.related?.length && (
              <div className="pm-row">
                <span className="pm-label">Also on</span>
                <span className="pm-value">{current.related.map((r) => r.replace(/^https:\/\//, '')).join(', ')}</span>
              </div>
            )}
            {current.notes && (
              <div className="pm-row">
                <span className="pm-label">Notes</span>
                <span className="pm-value pm-select pm-wrap">{current.notes}</span>
              </div>
            )}
          </div>
        </section>
        {current.historyCount > 0 && (
          <div className="settings-group-rows">
            <div className="pm-row">
              <button className="pm-disclose" aria-expanded={history} onClick={() => setHistory(!history)}>
                <IconChevronRight size={13} />
                <span className="pm-value">Password history</span>
                <small>{current.historyCount} previous</small>
              </button>
            </div>
            {history &&
              Array.from({ length: current.historyCount }, (_, i) => (
                <div className="pm-row" key={i}>
                  <span className="pm-label">Previous {i + 1}</span>
                  <code className="pm-value" data-hidden={visibleSecret?.index === i ? undefined : ''}>
                    {visibleSecret?.index === i ? visibleSecret.value : '••••••••'}
                  </code>
                  <button
                    className="icon-btn pm-icon"
                    aria-label={visibleSecret?.index === i ? 'Hide previous password' : 'Show previous password'}
                    onClick={() => reveal(i)}
                  >
                    {visibleSecret?.index === i ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                  </button>
                </div>
              ))}
            {history && (
              <div className="pm-row pm-row-end">
                <button className="settings-btn pm-danger" onClick={() => change('clearHistory')}>
                  {confirm === 'clearHistory' ? 'Confirm clear' : 'Clear history'}
                </button>
              </div>
            )}
          </div>
        )}
        <footer className="pm-actions">
          <button className="settings-btn settings-btn-icon" onClick={() => edit(current)}>
            <IconPencil size={14} /> Edit
          </button>
          <button className="settings-btn pm-quiet" onClick={() => change('trash')}>
            Move to deleted
          </button>
        </footer>
      </div>
    )
  }

  const menuItem = (icon: ReactNode, label: string, onClick: () => void, hint?: string) => (
    <button
      role="menuitem"
      className="pm-menu-item"
      onClick={() => {
        setMenu(false)
        onClick()
      }}
    >
      {icon}
      {label}
      {hint && <small>{hint}</small>}
    </button>
  )

  return (
    <dialog
      ref={dialog}
      className="vault manager"
      aria-label="Cooper Passwords"
      onCancel={(e) => {
        e.preventDefault()
        if (menu) setMenu(false)
        else if (draft || backup) reset()
        else close()
      }}
      onPointerDown={(e) => {
        void api.passwordActivity()
        if (menu && !(e.target as Element).closest('.pm-menu-wrap')) setMenu(false)
      }}
      onKeyDown={() => void api.passwordActivity()}
    >
      <fieldset className="pm-shell" disabled={busy}>
        <aside className="pm-rail">
          <div className="pm-top">
            <IconKey size={16} />
            <strong>Passwords</strong>
            <button className="icon-btn pm-icon" aria-label="Add password" title="Add password" onClick={() => edit()}>
              <IconPlus size={16} />
            </button>
          </div>
          <label className="settings-search pm-search">
            <IconSearch size={14} aria-hidden />
            <input
              ref={search}
              placeholder="Search"
              spellCheck={false}
              aria-label="Search passwords"
              value={query}
              onChange={(e) => {
                reset()
                setQuery(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                e.preventDefault()
                const n = visible.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1)
                if (visible[n]) {
                  select(visible[n].id)
                  dialog.current?.querySelectorAll('.pm-item')[n]?.scrollIntoView({ block: 'nearest' })
                }
              }}
            />
          </label>
          <nav className="pm-filters">
            {filters.map((f) => (
              <button
                key={f}
                className="pm-chip"
                aria-pressed={f === filter}
                onClick={() => {
                  select('')
                  setFilter(f)
                }}
              >
                {f}
                {f === 'Security' && !!issues && <span className="pm-count">{issues}</span>}
              </button>
            ))}
          </nav>
          {filter === 'Security' && (
            <p className="pm-summary">
              {weak} weak · {reused} reused · checked on this device
            </p>
          )}
          <div className="pm-list">
            {visible.map((e) => (
              <button
                key={e.id}
                className="pm-item"
                aria-current={!draft && !backup && current?.id === e.id}
                onClick={() => select(e.id)}
              >
                <Tile entry={e} icon={icons.get(e.origin)} size={26} />
                <span className="pm-item-text">
                  <b>{e.host}</b>
                  <small>{e.username || 'No username'}</small>
                </span>
                {(e.weak || e.reused) && !e.deletedAt && (
                  <span className="pm-flag" title={e.weak ? 'Weak password' : 'Reused password'} />
                )}
                {e.favorite && <IconStar size={12} className="pm-fav" />}
              </button>
            ))}
            {!visible.length && <p className="pm-empty">{query ? 'No matching accounts' : 'No accounts here'}</p>}
          </div>
        </aside>
        <main className="pm-main">
          <div className="pm-head">
            <button className="icon-btn pm-icon" aria-label="Lock" title="Lock" onClick={close}>
              <IconLock size={15} />
            </button>
            <div className="pm-menu-wrap">
              <button
                className="icon-btn pm-icon"
                aria-label="More"
                aria-haspopup="menu"
                aria-expanded={menu}
                data-open={menu ? '' : undefined}
                onClick={() => setMenu(!menu)}
              >
                <IconDots size={16} />
              </button>
              {menu && (
                <div className="pm-menu" role="menu">
                  {menuItem(<IconShieldCheck size={15} />, 'Encrypted backup…', () => {
                    reset()
                    setBackup('backup')
                  })}
                  {menuItem(<IconRestore size={15} />, 'Restore backup…', () => {
                    reset()
                    setBackup('restore')
                  })}
                  <div className="pm-menu-sep" />
                  {menuItem(<IconFileImport size={15} />, 'Import CSV…', () =>
                    void run(async () => {
                      const result = await api.importPasswordsCsv()
                      if (result) {
                        setRows((await api.unlockPasswords()) ?? [])
                        setMessage('Imported ' + result.imported + ' · skipped ' + result.skipped)
                      }
                    })
                  )}
                  {menuItem(
                    <IconFileExport size={15} />,
                    'Export CSV…',
                    () =>
                      void run(async () => {
                        if (await api.exportPasswordsCsv()) setMessage('Unencrypted CSV saved')
                      }),
                    'Unencrypted'
                  )}
                </div>
              )}
            </div>
            <span className="pm-head-sep" aria-hidden />
            <button className="icon-btn pm-icon" aria-label="Close" title="Close (Esc)" onClick={close}>
              <IconX size={16} />
            </button>
          </div>
          {!!status?.unavailable && (
            <p className="pm-alert" role="alert">
              {status.unavailable} unreadable entries left unchanged. They may contain unencrypted data and are excluded
              from backups.
            </p>
          )}
          <div className="pm-body">{body}</div>
          <p className="pm-toast" role="status" aria-busy={busy} data-show={message ? '' : undefined}>
            {message || lastMessage.current}
          </p>
        </main>
      </fieldset>
    </dialog>
  )
}
