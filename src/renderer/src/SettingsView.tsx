import { IconDownload, IconPlus, IconPuzzle, IconSettings, IconShield, IconTrash, IconUsers, IconX } from '@tabler/icons-react'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { SEARCH_ENGINES, type SearchEngineId, type Settings } from '../../shared/settings'
import { SPACE_HUES, type ExtensionInfo, type Space } from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'

const api = window.cooper

type Page = 'general' | 'profiles' | 'privacy' | 'extensions' | 'downloads'

/** ⌘, settings, rendered in its own overlay view above the page. */
export function SettingsView() {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState<Settings | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [hosts, setHosts] = useState('')
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [page, setPage] = useState<Page>('general')

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'settings-open') return
        setOpen(true)
        setPage(c.section ?? 'general')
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

  const pages: { id: Page; label: string; icon: typeof IconSettings }[] = [
    { id: 'general', label: 'General', icon: IconSettings },
    { id: 'profiles', label: 'Profiles', icon: IconUsers },
    { id: 'privacy', label: 'Privacy', icon: IconShield },
    { id: 'extensions', label: 'Extensions', icon: IconPuzzle },
    { id: 'downloads', label: 'Downloads', icon: IconDownload }
  ]
  const title = pages.find((p) => p.id === page)!.label

  return (
    <motion.div
      className="palette-backdrop settings-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
    >
      <motion.div
        className="settings"
        role="dialog"
        aria-labelledby="settings-title"
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
      >
        <nav className="settings-nav" aria-label="Settings">
          {pages.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className="settings-nav-item"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => setPage(id)}
            >
              <Icon size={16} stroke={1.75} aria-hidden />
              {label}
            </button>
          ))}
        </nav>

        <section className="settings-main">
          <header className="settings-head">
            <h1 id="settings-title">{title}</h1>
            <button className="icon-btn" aria-label="Close settings" onClick={close}>
              <IconX size={14} stroke={1.75} aria-hidden />
            </button>
          </header>

          <div className="settings-body" key={page}>
            {page === 'general' && (
              <>
                <Group title="Search">
                  <Row label="Search engine" hint="Used when you type words instead of an address.">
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
                  </Row>
                </Group>
                <Group title="Links">
                  <Row label="Links from other apps open in" hint="Links you click in Mail, Slack and so on start a new trail here.">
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
                  </Row>
                </Group>
                {Object.keys(s.zoom).length > 0 && (
                  <Group title="Zoom">
                    <Row label="Sites with custom zoom" hint={Object.keys(s.zoom).join(', ')}>
                      <button className="settings-btn" onClick={() => update({ zoom: {} })}>
                        Reset all
                      </button>
                    </Row>
                  </Group>
                )}
              </>
            )}

            {page === 'profiles' && (
              <>
                {[...spaces]
                  .sort((a, b) => a.order - b.order)
                  .map((sp) => (
                    <Profile key={sp.id} space={sp} canDelete={spaces.length > 1} />
                  ))}
                <div className="settings-foot">
                  <button className="settings-btn settings-btn-icon" onClick={() => api.createSpace(true)}>
                    <IconPlus size={13} stroke={2} aria-hidden />
                    New profile
                  </button>
                  <p className="settings-hint">
                    Each profile keeps its own trails. Separate logins gives it its own cookies, so you can be signed in to
                    different accounts.
                  </p>
                </div>
              </>
            )}

            {page === 'privacy' && (
              <>
                <Group title="Blocking">
                  <Row label="Block ads and trackers">
                    <Toggle checked={s.adBlock} onChange={(v) => update({ adBlock: v })} />
                  </Row>
                </Group>
                <Group
                  title="Sign-in sites"
                  hint="One per line, e.g. sso.yourcompany.com. Steps on these sites won't add pages to your trail."
                >
                  <div className="settings-row-block">
                    <textarea
                      value={hosts}
                      rows={4}
                      spellCheck={false}
                      placeholder="sso.yourcompany.com"
                      aria-label="Treat these sites as sign-in"
                      onChange={(e) => setHosts(e.target.value)}
                      onBlur={saveHosts}
                    />
                  </div>
                </Group>
              </>
            )}

            {page === 'extensions' && (
              <Group
                title="Installed"
                hint="Install from the Chrome Web Store with “Add to Chrome”. Bitwarden works; 1Password’s extension needs its desktop app connection, which isn’t supported."
              >
                {exts.length === 0 && <Row label="No extensions yet" muted />}
                {exts.map((x) => (
                  <Row key={x.id} label={x.name} detail={x.version}>
                    <button className="settings-btn" onClick={async () => setExts(await api.removeExtension(x.id))}>
                      Remove
                    </button>
                  </Row>
                ))}
                <Row label="Chrome Web Store">
                  <button className="settings-btn" onClick={() => api.openWebStore()}>
                    Get extensions…
                  </button>
                </Row>
              </Group>
            )}

            {page === 'downloads' && (
              <Group title="Saving">
                <Row
                  label="Save files to"
                  detail={s.downloadsDir ? s.downloadsDir.replace(/^\/Users\/[^/]+/, '~') : '~/Downloads'}
                >
                  <button className="settings-btn" onClick={async () => setS(await api.chooseDownloadsDir())}>
                    Change…
                  </button>
                </Row>
                <Row label="Ask where to save each file">
                  <Toggle checked={s.askWhereToSave} onChange={(v) => update({ askWhereToSave: v })} />
                </Row>
              </Group>
            )}
          </div>
        </section>
      </motion.div>
    </motion.div>
  )
}

/** One profile in Settings: its name, color and logins, as one group. */
function Profile({ space, canDelete }: { space: Space; canDelete: boolean }) {
  const [name, setName] = useState(space.name)
  useEffect(() => setName(space.name), [space.name])
  const commit = () => {
    if (name.trim() && name.trim() !== space.name) void api.renameSpace(space.id, name.trim())
    else setName(space.name)
  }
  return (
    <div className="settings-group-rows profile-group">
      <div className="settings-row profile-head">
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
      <Row label="Color">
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
      </Row>
      <Row label="Separate cookies and logins">
        <Toggle checked={space.isolated} onChange={(v) => api.setSpaceIsolated(space.id, v)} />
      </Row>
    </div>
  )
}

/** A titled group of rows; rows sit on their own surface, separated by tone. */
function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="settings-group">
      <h2 className="settings-group-title">{title}</h2>
      <div className="settings-group-rows">{children}</div>
      {hint && <p className="settings-hint">{hint}</p>}
    </div>
  )
}

/** Label (and optional detail) on the left, its control on the right. */
function Row({
  label,
  detail,
  hint,
  muted,
  children
}: {
  label: string
  detail?: string
  hint?: string
  muted?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className="settings-row" data-muted={muted || undefined}>
      <div className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {detail && <span className="settings-row-detail">{detail}</span>}
        {hint && <span className="settings-row-hint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={checked} className="settings-toggle" onClick={() => onChange(!checked)}>
      <span />
    </button>
  )
}
