import { IconPlus, IconTrash, IconX } from '@tabler/icons-react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { SEARCH_ENGINES, type SearchEngineId, type Settings } from '../../shared/settings'
import { SPACE_HUES, type ExtensionInfo, type Space } from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'

const api = window.cooper

/** ⌘, settings, rendered in its own overlay view above the page. */
export function SettingsView() {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState<Settings | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [hosts, setHosts] = useState('')
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [section, setSection] = useState<'profiles' | undefined>()
  const profilesRef = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'settings-open') return
        setOpen(true)
        setSection(c.section)
        void api.getSettings().then((v) => {
          setS(v)
          setHosts(v.signInHosts.join('\n'))
        })
        void api.listExtensions().then(setExts)
        void api.ready().then((snap) => {
          setSpaces(snap.spaces)
          const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId)
          if (sp) document.documentElement.style.setProperty('--h', String(sp.hue))
        })
      }),
    []
  )

  // Profiles change from here and from the sidebar; keep the list live.
  useEffect(() => api.onState((snap) => setSpaces(snap.spaces)), [])

  // Opened from the profile list: bring the Profiles section into view.
  useEffect(() => {
    if (open && s && section === 'profiles') profilesRef.current?.scrollIntoView({ block: 'start' })
  }, [open, !!s, section])

  const update = async (patch: Partial<Settings>) => setS(await api.updateSettings(patch))
  const saveHosts = () => update({ signInHosts: hosts.split(/[\s,]+/).filter(Boolean) })
  const close = () => {
    saveHosts()
    setOpen(false)
    void api.closeSettings()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!open || !s) return null

  return (
    <motion.div
      className="palette-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
    >
      <motion.div
        className="palette settings"
        role="dialog"
        aria-labelledby="settings-title"
        initial={{ opacity: 0, scale: 0.97, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
      >
        <header className="settings-head">
          <h1 id="settings-title">Settings</h1>
          <button className="icon-btn" aria-label="Close settings" onClick={close}>
            <IconX size={14} stroke={1.75} aria-hidden />
          </button>
        </header>

        <div className="settings-body">
          <div ref={profilesRef}>
            <Field label="Profiles" hint="Each profile keeps its own trails. Separate logins gives it its own cookies, so you can be signed in to different accounts.">
              {[...spaces]
                .sort((a, b) => a.order - b.order)
                .map((sp) => (
                  <Profile key={sp.id} space={sp} canDelete={spaces.length > 1} />
                ))}
              <div>
                <button className="settings-btn settings-btn-icon" onClick={() => api.createSpace(true)}>
                  <IconPlus size={13} stroke={2} aria-hidden />
                  New profile
                </button>
              </div>
            </Field>
          </div>

          <Field label="Privacy">
            <label className="settings-check">
              <input type="checkbox" checked={s.adBlock} onChange={(e) => update({ adBlock: e.target.checked })} />
              Block ads and trackers
            </label>
          </Field>

          <Field
            label="Extensions"
            hint="Install from the Chrome Web Store with “Add to Chrome”. Bitwarden works; 1Password’s extension needs its desktop app connection, which isn’t supported."
          >
            {exts.length === 0 && <div className="settings-path">No extensions yet.</div>}
            {exts.map((x) => (
              <div className="settings-row" key={x.id}>
                <span className="settings-ext">
                  {x.name} <span className="settings-path">{x.version}</span>
                </span>
                <button className="settings-btn" onClick={async () => setExts(await api.removeExtension(x.id))}>
                  Remove
                </button>
              </div>
            ))}
            <div>
              <button className="settings-btn" onClick={() => api.openWebStore()}>
                Get extensions…
              </button>
            </div>
          </Field>

          <Field label="Search engine" hint="Used when you type words instead of an address.">
            <select
              value={s.searchEngine}
              onChange={(e) => update({ searchEngine: e.target.value as SearchEngineId })}
            >
              {Object.entries(SEARCH_ENGINES).map(([id, e]) => (
                <option key={id} value={id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Links from other apps open in" hint="Links you click in Mail, Slack and so on start a new trail here.">
            <select
              value={s.externalLinksSpaceId ?? ''}
              onChange={(e) => update({ externalLinksSpaceId: e.target.value || null })}
            >
              <option value="">The profile you're in</option>
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Treat these sites as sign-in"
            hint="One per line, e.g. sso.yourcompany.com. Steps on these sites won't add pages to your trail."
          >
            <textarea
              value={hosts}
              rows={3}
              spellCheck={false}
              placeholder="sso.yourcompany.com"
              onChange={(e) => setHosts(e.target.value)}
              onBlur={saveHosts}
            />
          </Field>

          <Field label="Downloads">
            <div className="settings-row">
              <span className="settings-path" title={s.downloadsDir || 'Downloads'}>
                {s.downloadsDir ? s.downloadsDir.replace(/^\/Users\/[^/]+/, '~') : '~/Downloads'}
              </span>
              <button className="settings-btn" onClick={async () => setS(await api.chooseDownloadsDir())}>
                Change…
              </button>
            </div>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={s.askWhereToSave}
                onChange={(e) => update({ askWhereToSave: e.target.checked })}
              />
              Ask where to save each file
            </label>
          </Field>

          {Object.keys(s.zoom).length > 0 && (
            <Field label="Sites with custom zoom">
              <div className="settings-row">
                <span className="settings-path">{Object.keys(s.zoom).join(', ')}</span>
                <button className="settings-btn" onClick={() => update({ zoom: {} })}>
                  Reset all
                </button>
              </div>
            </Field>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

/** One profile in Settings: its name, color and logins. */
function Profile({ space, canDelete }: { space: Space; canDelete: boolean }) {
  const [name, setName] = useState(space.name)
  useEffect(() => setName(space.name), [space.name])
  const commit = () => {
    if (name.trim() && name.trim() !== space.name) void api.renameSpace(space.id, name.trim())
    else setName(space.name)
  }
  return (
    <div className="profile-card">
      <div className="settings-row">
        <SpaceOrb hue={space.hue} />
        <input
          className="profile-name"
          value={name}
          spellCheck={false}
          aria-label="Profile name"
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.stopPropagation()
              setName(space.name)
              requestAnimationFrame(() => (e.target as HTMLInputElement).blur())
            }
          }}
        />
        <button
          className="icon-btn"
          aria-label={`Delete ${space.name}`}
          title={canDelete ? 'Delete profile' : "The last profile can't be deleted"}
          disabled={!canDelete}
          onClick={() => api.deleteSpace(space.id)}
        >
          <IconTrash size={14} stroke={1.75} aria-hidden />
        </button>
      </div>
      <div className="profile-colors" role="radiogroup" aria-label="Color">
        {SPACE_HUES.map((hue) => (
          <button
            key={hue}
            role="radio"
            aria-checked={Math.round(space.hue) === hue}
            aria-label={`Hue ${hue}`}
            className="profile-color"
            onClick={() => api.setSpaceHue(space.id, hue)}
          >
            <SpaceOrb hue={hue} />
          </button>
        ))}
      </div>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={space.isolated}
          onChange={(e) => api.setSpaceIsolated(space.id, e.target.checked)}
        />
        Separate cookies and logins
      </label>
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="settings-field">
      <div className="settings-label">{label}</div>
      {children}
      {hint && <div className="settings-hint">{hint}</div>}
    </div>
  )
}
