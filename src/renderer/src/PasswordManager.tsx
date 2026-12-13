import { useEffect, useRef, useState } from 'react'
import {
  IconCopy,
  IconEye,
  IconEyeOff,
  IconKey,
  IconLock,
  IconPlus,
  IconStar,
  IconStarFilled,
  IconX
} from '@tabler/icons-react'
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
  useEffect(() => {
    void api.passwordPrompt().then((p) => {
      setPrompt(p)
      setUser(p?.username ?? '')
    })
  }, [])
  if (!prompt) return null
  const answer = (choice: 'save' | 'never' | 'cancel') => void api.answerPasswordPrompt(choice, user).catch(() => {})
  return (
    <section
      className="vault bubble"
      onKeyDown={(e) => {
        if (e.key === 'Escape') answer('cancel')
      }}
    >
      <header>
        <IconKey size={17} />
        <strong>{prompt.update ? 'Update' : 'Save'} password?</strong>
        <button aria-label="Dismiss" onClick={() => answer('cancel')}>
          <IconX size={16} />
        </button>
      </header>
      <p>{prompt.origin}</p>
      <label>
        Username
        <input value={user} onChange={(e) => setUser(e.target.value)} />
      </label>
      <label>
        Password
        <input readOnly type="password" value="••••••••••••" />
      </label>
      <footer>
        <button onClick={() => answer('never')}>Never for this site</button>
        <button onClick={() => answer('cancel')}>Not now</button>
        <button className="primary" onClick={() => answer('save')}>
          {prompt.update ? 'Update' : 'Save'}
        </button>
      </footer>
    </section>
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
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<VaultChange>()
  const [shown, setShown] = useState(false)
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
    })
  }
  function reveal(index?: number) {
    if (secret?.id === current.id && secret.index === index) return setSecret(undefined)
    void run(async () => {
      const value = await api.revealPassword(current.id, index)
      if (value && document.hasFocus()) setSecret({ id: current.id, value, index })
      else setMessage('Password hidden. Verify your identity and keep this window active.')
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
  }
  const visibleSecret = current && secret?.id === current.id ? secret : undefined
  return (
    <dialog
      ref={dialog}
      className="vault manager"
      aria-label="Cooper Passwords"
      onCancel={(e) => {
        e.preventDefault()
        if (draft || backup) reset()
        else close()
      }}
      onPointerDown={() => void api.passwordActivity()}
      onKeyDown={(e) => {
        void api.passwordActivity()
        if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
          e.preventDefault()
          search.current?.focus()
        }
      }}
    >
      <header>
        <IconKey size={19} />
        <strong>Passwords</strong>
        <button disabled={busy} onClick={() => edit()}>
          <IconPlus size={15} /> Add
        </button>
        <button onClick={close}>
          <IconLock size={15} /> Lock
        </button>
      </header>
      {!!status?.unavailable && (
        <p role="alert">
          {status.unavailable} unreadable entries left unchanged. They may contain unencrypted data and are excluded
          from backups.
        </p>
      )}
      <fieldset disabled={busy}>
        <aside>
          <input
            ref={search}
            type="search"
            placeholder="Search passwords"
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
                reset()
                setId(visible[n].id)
                dialog.current?.querySelectorAll('.account')[n]?.scrollIntoView({ block: 'nearest' })
              }
            }}
          />
          <nav>
            {filters.map((f) => (
              <button
                key={f}
                aria-pressed={f === filter}
                onClick={() => {
                  reset()
                  setFilter(f)
                  setId('')
                }}
              >
                {f}
                {f === 'Security' && issues ? ' · ' + issues : ''}
              </button>
            ))}
          </nav>
          {filter === 'Security' && (
            <p>
              {weak} weak · {reused} reused · Checked locally
            </p>
          )}
          <div className="accounts">
            {visible.map((e) => (
              <button
                key={e.id}
                className="account"
                aria-pressed={current.id === e.id}
                onClick={() => {
                  reset()
                  setId(e.id)
                }}
              >
                <i>{icons.has(e.origin) ? <img src={icons.get(e.origin)} alt="" /> : e.host[0].toUpperCase()}</i>
                <span>
                  <b>{e.host}</b>
                  <small>{e.username || 'No username'}</small>
                </span>
                {e.favorite && <IconStarFilled size={13} />}
              </button>
            ))}
            {!visible.length && <p>{query ? 'No matching accounts' : 'No accounts here'}</p>}
          </div>
        </aside>
        <article>
          {backup ? (
            <>
              <h2>{backup === 'backup' ? 'Encrypted backup' : 'Restore backup'}</h2>
              <p>
                {backup === 'backup'
                  ? 'Includes password history and recently deleted accounts. Use a separate passphrase of at least 14 characters. Cooper cannot recover it.'
                  : 'Choose your encrypted backup after entering its passphrase. Existing accounts are kept.'}
              </p>
              <label>
                Backup passphrase
                <input type="password" value={phrase} onChange={(e) => setPhrase(e.target.value)} />
              </label>
              {backup === 'backup' && (
                <label>
                  Confirm passphrase
                  <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
                </label>
              )}
              <footer>
                <button onClick={reset}>Cancel</button>
                <button
                  className="primary"
                  disabled={phrase.length < 14 || (backup === 'backup' && repeat !== phrase)}
                  onClick={() =>
                    void run(async () => {
                      const result = await api.passwordBackup(backup, phrase)
                      reset()
                      setMessage(result)
                      if (backup === 'restore' && result.startsWith('Restored'))
                        setRows((await api.unlockPasswords()) ?? [])
                    })
                  }
                >
                  Choose file…
                </button>
              </footer>
            </>
          ) : draft ? (
            <>
              <h2>{draft.id ? 'Edit account' : 'Add account'}</h2>
              <label>
                Website
                <input
                  value={draft.url}
                  placeholder="https://example.com"
                  onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                />
              </label>
              <label>
                Username
                <input value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
              </label>
              <label>
                Password
                <input
                  type={shown ? 'text' : 'password'}
                  value={draft.password}
                  placeholder={draft.id ? 'Leave blank to keep current password' : ''}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                />
              </label>
              <footer>
                <button onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
                <button
                  onClick={() =>
                    void run(async () => setDraft({ ...draft, password: await api.generatePassword(length, mode) }))
                  }
                >
                  Generate
                </button>
                <select
                  aria-label="Generator type"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                >
                  <option value="random">Random</option>
                  <option value="letters">Letters & digits</option>
                  <option value="phrase">Passphrase</option>
                </select>
                {mode !== 'phrase' && (
                  <input
                    aria-label="Length"
                    type="number"
                    min={12}
                    max={64}
                    value={length}
                    onChange={(e) => setLength(Number(e.target.value))}
                  />
                )}
              </footer>
              <label>
                Autofill in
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
              <label>
                Also allow filling on these HTTPS sites
                <input
                  placeholder="login.example.com, app.example.com"
                  value={linked}
                  onChange={(e) => setLinked(e.target.value)}
                />
              </label>
              <label>
                Notes
                <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </label>
              <footer>
                <button onClick={reset}>Cancel</button>
                <button
                  disabled={!draft.url.trim() || (!draft.id && !draft.password)}
                  className="primary"
                  onClick={() => void run(save)}
                >
                  Save
                </button>
              </footer>
            </>
          ) : current ? (
            <>
              <header>
                <h2>{current.host}</h2>
                {!current.deletedAt && (
                  <button aria-label="Favorite" aria-pressed={!!current.favorite} onClick={() => change('favorite')}>
                    {current.favorite ? <IconStarFilled size={16} /> : <IconStar size={16} />}
                  </button>
                )}
              </header>
              <p>{current.origin}</p>
              <label>
                Username<b>{current.username || 'None'}</b>
              </label>
              {current.deletedAt ? (
                <>
                  <p>
                    Automatically removed after 30 days on the next unlock. Deleted{' '}
                    {new Date(current.deletedAt).toLocaleDateString()}.
                  </p>
                  <footer>
                    <button onClick={() => change('restore')}>Restore</button>
                    <button onClick={() => change('erase')}>
                      {confirm === 'erase' ? 'Confirm permanent deletion' : 'Delete permanently'}
                    </button>
                  </footer>
                </>
              ) : (
                <>
                  <label>Password</label>
                  <header>
                    <code>
                      {visibleSecret?.index === undefined && visibleSecret ? visibleSecret.value : '••••••••••••'}
                    </code>
                    <button aria-label="Show or hide password" onClick={() => reveal()}>
                      {visibleSecret ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                    </button>
                    <button
                      aria-label="Copy password"
                      onClick={() =>
                        void run(async () =>
                          setMessage(
                            (await api.copyPassword(current.id)) ? 'Copied · clears in 30 seconds' : 'Copy canceled'
                          )
                        )
                      }
                    >
                      <IconCopy size={16} />
                    </button>
                  </header>
                  {(current.weak || current.reused) && (
                    <p className="issue">
                      {[current.weak && 'Weak password', current.reused && 'Reused password']
                        .filter(Boolean)
                        .join(' · ')}
                      {current.origin.startsWith('https://') && (
                        <button
                          onClick={() => {
                            close()
                            void api
                              .closeSettings()
                              .then(() => api.openInput(current.origin + '/.well-known/change-password'))
                          }}
                        >
                          Change password ↗
                        </button>
                      )}
                    </p>
                  )}
                  <label>
                    Autofill in
                    <b>
                      {current.scope
                        ? (scopes.find((s) => s.id === current.scope)?.name ?? 'Unavailable Space')
                        : 'All profiles and Spaces'}
                    </b>
                  </label>
                  {!!current.related?.length && (
                    <label>
                      Also allowed on<b>{current.related.join(', ')}</b>
                    </label>
                  )}
                  {current.notes && (
                    <label>
                      Notes<b>{current.notes}</b>
                    </label>
                  )}
                  {current.historyCount > 0 && (
                    <details>
                      <summary>Password history · {current.historyCount}</summary>
                      {Array.from({ length: current.historyCount }, (_, i) => (
                        <p key={i}>
                          <button onClick={() => reveal(i)}>Previous {i + 1}</button>{' '}
                          <code>{visibleSecret?.index === i ? visibleSecret.value : '••••••••'}</code>
                        </p>
                      ))}
                      <button onClick={() => change('clearHistory')}>
                        {confirm === 'clearHistory' ? 'Confirm clear' : 'Clear history'}
                      </button>
                    </details>
                  )}
                  <footer>
                    <button onClick={() => edit(current)}>Edit</button>
                    <button onClick={() => change('trash')}>Move to deleted</button>
                  </footer>
                </>
              )}
            </>
          ) : (
            <>
              <IconLock size={24} />
              <h2>{filter === 'Security' ? 'No flagged accounts' : 'No accounts selected'}</h2>
              <p>
                {filter === 'Security'
                  ? 'Checks for weak and reused passwords run on this device.'
                  : 'Add a login, import a CSV or restore an encrypted backup.'}
              </p>
            </>
          )}
        </article>
      </fieldset>
      <p role="status">{busy ? 'Working…' : message}</p>
      <footer inert={busy}>
        <button
          onClick={() => {
            reset()
            setBackup('backup')
          }}
        >
          Back up…
        </button>
        <button
          onClick={() => {
            reset()
            setBackup('restore')
          }}
        >
          Restore…
        </button>
        <button
          onClick={() =>
            void run(async () => {
              const result = await api.importPasswordsCsv()
              if (result) {
                setRows((await api.unlockPasswords()) ?? [])
                setMessage('Imported ' + result.imported + ' · skipped ' + result.skipped)
              }
            })
          }
        >
          Import CSV
        </button>
        <button
          onClick={() =>
            void run(async () => {
              if (await api.exportPasswordsCsv()) setMessage('Unencrypted CSV saved')
            })
          }
        >
          Export CSV
        </button>
      </footer>
    </dialog>
  )
}
