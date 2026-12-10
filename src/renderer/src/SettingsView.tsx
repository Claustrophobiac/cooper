import {
  IconBinaryTreeFilled,
  IconChevronDown,
  IconInfoCircleFilled,
  IconKeyboardFilled,
  IconMinus,
  IconPaletteFilled,
  IconPlus,
  IconPuzzleFilled,
  IconRotateClockwise,
  IconSearch,
  IconSettingsFilled,
  IconShieldFilled,
  IconTrashFilled,
  IconUserFilled,
  IconWorldFilled,
  IconX
} from '@tabler/icons-react'
import { motion } from 'motion/react'
import { createContext, useContext, useEffect, useState } from 'react'
import {
  DEFAULT_ZOOM_OPTIONS,
  MAILTO_HANDLERS,
  SEARCH_ENGINES,
  WARM_OPTIONS,
  type AutoFoldMode,
  type CmdClickLinkMode,
  type DownloadsClickMode,
  type MailtoHandlerId,
  type MiddleClickRowMode,
  type NewTrailPosition,
  type SameSiteLinksMode,
  type SearchEngineId,
  type Settings,
  type SiteShortcut,
  type SpaceSpacingMode,
  type StartupMode,
  type ThemeMode,
  type TrailIconMode
} from '../../shared/settings'
import {
  eventToAccelerator,
  formatAccelerator,
  formatHeldModifiers,
  resolveShortcut,
  SHORTCUT_BY_ID,
  SHORTCUT_DEFS,
  SHORTCUT_GROUPS_META,
  type ShortcutId,
  type ShortcutOverrides
} from '../../shared/shortcuts'
import { SPACE_HUES, type AppInfo, type ExtensionInfo, type SectionSummary, type SettingsSection, type Space } from '../../shared/types'
import { SectionIconButton } from './SectionIconPicker'
import { SpaceOrb } from './SpaceOrb'

const api = window.cooper

type Page = SettingsSection

interface NavItem {
  id: Page
  label: string
  icon: typeof IconSettingsFilled
  /** Draws a subtle divider above this section in the sidebar. */
  divide?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { id: 'general', label: 'General', icon: IconSettingsFilled },
  { id: 'appearance', label: 'Appearance', icon: IconPaletteFilled },
  { id: 'trails', label: 'Trails', icon: IconBinaryTreeFilled },
  { id: 'browsing', label: 'Browsing', icon: IconWorldFilled },
  { id: 'profiles', label: 'Profiles & Spaces', icon: IconUserFilled },
  { id: 'privacy', label: 'Privacy', icon: IconShieldFilled, divide: true },
  { id: 'extensions', label: 'Extensions', icon: IconPuzzleFilled },
  { id: 'shortcuts', label: 'Keyboard & Mouse', icon: IconKeyboardFilled },
  { id: 'about', label: 'About', icon: IconInfoCircleFilled, divide: true }
]

/**
 * Search: every page renders at once and each row shows only if it matches.
 * A match on a page or group name keeps everything under it (`hit`).
 */
const Search = createContext({ q: '', hit: false })

/** Every word of the query starts a word in `texts` ("cook" finds cookies; "ads" doesn't find Downloads). */
function matches(q: string, ...texts: (string | undefined)[]): boolean {
  const words = texts.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => words.some((x) => x.startsWith(w)))
}

/** Shows children if the search is empty, a parent matched, or `texts` match; passes the hit down. */
function useMatch(...texts: (string | undefined)[]): { show: boolean; hit: boolean; q: string } {
  const { q, hit } = useContext(Search)
  const self = !!q && matches(q, ...texts)
  return { show: !q || hit || self, hit: hit || self, q }
}

/** ⌘, settings, rendered in its own overlay view above the page. */
export function SettingsView() {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState<Settings | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [sections, setSections] = useState<SectionSummary[]>([])
  const [openIconKey, setOpenIconKey] = useState<string | null>(null)
  const [hosts, setHosts] = useState('')
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [page, setPage] = useState<Page>('general')
  const [q, setQ] = useState('')
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  const [heldMods, setHeldMods] = useState('')
  const [shortcutNotice, setShortcutNotice] = useState<{ id: ShortcutId; text: string } | null>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'settings-open') return
        setOpen(true)
        setPage(c.section ?? 'general')
        setQ('')
        void api.getSettings().then((v) => {
          setS(v)
          setHosts(v.signInHosts.join('\n'))
        })
        void api.listExtensions().then(setExts)
        void api.listSections().then(setSections)
        void api.getAppInfo().then(setInfo)
        void api.ready().then((snap) => {
          setSpaces(snap.spaces)
          const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId)
          if (sp) document.documentElement.style.setProperty('--h', String(sp.hue))
        })
      }),
    []
  )

  // Profiles & Spaces change from here and from the sidebar; keep both lists live.
  useEffect(
    () =>
      api.onState((snap) => {
        setSpaces(snap.spaces)
        void api.listSections().then(setSections)
      }),
    []
  )

  const update = async (patch: Partial<Settings>) => setS(await api.updateSettings(patch))
  const saveHosts = () => update({ signInHosts: hosts.split(/[\s,]+/).filter(Boolean) })
  const close = () => {
    setRecordingId(null)
    setOpenIconKey(null)
    void saveHosts()
    setOpen(false)
    void api.closeSettings()
  }

  const applyShortcut = (id: ShortcutId, accel: string) => {
    if (!s) return
    const next: ShortcutOverrides = { ...s.shortcuts }
    let conflictLabel: string | null = null
    if (accel) {
      for (const def of SHORTCUT_DEFS) {
        if (def.id === id) continue
        if (resolveShortcut(def.id, next) === accel) {
          next[def.id] = ''
          conflictLabel = def.label
        }
      }
    }
    if (accel === SHORTCUT_BY_ID[id].defaultAccelerator) delete next[id]
    else next[id] = accel
    void update({ shortcuts: next })
    if (conflictLabel) setShortcutNotice({ id, text: `Moved from “${conflictLabel}”` })
    else setShortcutNotice(null)
  }

  const resetShortcut = (id: ShortcutId) => {
    if (!s) return
    const defAccel = SHORTCUT_BY_ID[id].defaultAccelerator
    applyShortcut(id, defAccel)
  }

  useEffect(() => {
    if (!shortcutNotice) return
    const t = setTimeout(() => setShortcutNotice(null), 3500)
    return () => clearTimeout(t)
  }, [shortcutNotice])

  // Suspend Cooper's custom menu accelerators while recording so any existing combo can be captured.
  useEffect(() => {
    void api.setRecordingShortcut(open && recordingId !== null)
    if (!recordingId) setHeldMods('')
  }, [open, recordingId])

  useEffect(() => {
    if (!open || !recordingId) return
    const stop = () => setRecordingId(null)
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        stop()
        return
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        applyShortcut(recordingId, '')
        stop()
        return
      }
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift' || e.key === 'CapsLock') {
        setHeldMods(formatHeldModifiers(e))
        return
      }
      const accel = eventToAccelerator(e)
      if (!accel) {
        setShortcutNotice({ id: recordingId, text: 'Include ⌘, ⌥, or ⌃ (or use F1–F24)' })
        return
      }
      applyShortcut(recordingId, accel)
      stop()
    }
    const onKeyUp = (e: KeyboardEvent) => setHeldMods(formatHeldModifiers(e))
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.shortcut-kbd-btn[data-recording]')) return
      stop()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', stop)
    }
  })

  useEffect(() => {
    if (!open) return
    // Esc clears a search first, then closes (ignored while recording a shortcut).
    const onKey = (e: KeyboardEvent) => {
      if (recordingId || e.key !== 'Escape') return
      if (q) setQ('')
      else close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!open || !s) return null

  const searching = q.trim() !== ''
  const title = searching ? 'Results' : NAV_ITEMS.find((p) => p.id === page)!.label
  const label = (id: Page) => NAV_ITEMS.find((p) => p.id === id)!.label
  const show = (id: Page) => searching || page === id
  const customZoomHosts = Object.keys(s.zoom)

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
          <label className="settings-search">
            <IconSearch size={14} stroke={2} aria-hidden />
            <input
              value={q}
              placeholder="Search"
              spellCheck={false}
              aria-label="Search settings"
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          {NAV_ITEMS.map(({ id, label: navLabel, icon: Icon, divide }) => (
            <div key={id} className="settings-nav-slot">
              {divide && <div className="settings-nav-sep" role="separator" />}
              <button
                className="settings-nav-item"
                aria-current={!searching && page === id ? 'page' : undefined}
                onClick={() => {
                  setQ('')
                  setPage(id)
                }}
              >
                <Icon size={16} aria-hidden />
                {navLabel}
              </button>
            </div>
          ))}
        </nav>

        <section className="settings-main">
          <header className="settings-head">
            <h1 id="settings-title">{title}</h1>
            <button className="icon-btn" aria-label="Close settings" onClick={close}>
              <IconX size={14} stroke={1.75} aria-hidden />
            </button>
          </header>

          <div className="settings-body" key={searching ? 'search' : page} data-searching={searching || undefined}>
            {show('general') && (
              <SettingsPage title={label('general')} q={q.trim()}>
                <Group title="Your browser" keywords="default external links mail slack email mailto gmail fastmail outlook proton hey">
                  <Row
                    label="Open links from other apps"
                    hint={
                      info?.isDefaultBrowser
                        ? 'Cooper is set as your default browser.'
                        : 'Make Cooper the browser Mail, Slack and other apps send links to.'
                    }
                  >
                    <button
                      className="settings-btn"
                      disabled={info?.isDefaultBrowser}
                      onClick={async () => {
                        const ok = await api.setDefaultBrowser()
                        setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: ok } : cur))
                      }}
                    >
                      {info?.isDefaultBrowser ? 'Default' : 'Make default'}
                    </button>
                  </Row>
                  <Row
                    label="Email links open in"
                    hint="Write in Gmail or another webmail in a new trail, instead of your mail app."
                  >
                    <select
                      value={s.mailtoHandler}
                      onChange={(e) => update({ mailtoHandler: e.target.value as MailtoHandlerId })}
                    >
                      {Object.entries(MAILTO_HANDLERS).map(([id, m]) => (
                        <option key={id} value={id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </Row>
                </Group>
                <Group title="Downloads" keywords="saving folder location file">
                  <Row
                    label="Save to"
                    detail={s.downloadsDir ? s.downloadsDir.replace(/^\/Users\/[^/]+/, '~') : '~/Downloads'}
                  >
                    <div className="settings-inline">
                      <button className="settings-btn" onClick={() => api.openDownloadsFolder()}>
                        Show
                      </button>
                      <button className="settings-btn" onClick={async () => setS(await api.chooseDownloadsDir())}>
                        Change…
                      </button>
                    </div>
                  </Row>
                  <Row label="Ask where to save each file" hint="Show a save dialog before starting every download.">
                    <Toggle checked={s.askWhereToSave} onChange={(v) => update({ askWhereToSave: v })} />
                  </Row>
                </Group>
                <Group
                  title="Advanced"
                  collapsible
                  count={5}
                  keywords="quit confirm startup downloads button popover trail"
                >
                  <Row
                    label="Confirm before quitting"
                    hint="Ask before ⌘Q or Quit Cooper closes the browser."
                  >
                    <Toggle checked={s.confirmQuit} onChange={(v) => update({ confirmQuit: v })} />
                  </Row>
                  <Row label="On startup" hint="What Cooper shows when you open it.">
                    <select
                      value={s.startupMode}
                      onChange={(e) => update({ startupMode: e.target.value as StartupMode })}
                    >
                      <option value="restore">Restore last trail</option>
                      <option value="new-trail">Start a new trail</option>
                    </select>
                  </Row>
                  <Row
                    label="Always show the downloads button"
                    hint="When off, the downloads button only appears once you have downloads."
                  >
                    <Toggle
                      checked={s.alwaysShowDownloadsButton}
                      onChange={(v) => update({ alwaysShowDownloadsButton: v })}
                    />
                  </Row>
                  <Row
                    label="Open downloads list automatically"
                    hint="Pops up the downloads popover when a new download starts."
                  >
                    <Toggle checked={s.autoOpenDownloads} onChange={(v) => update({ autoOpenDownloads: v })} />
                  </Row>
                  <Row label="Open Downloads" hint="Choose what clicking the downloads button in the sidebar opens.">
                    <select
                      value={s.downloadsClickMode}
                      onChange={(e) => update({ downloadsClickMode: e.target.value as DownloadsClickMode })}
                    >
                      <option value="popover">In a popover</option>
                      <option value="page">As a trail</option>
                    </select>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('appearance') && (
              <SettingsPage title={label('appearance')} q={q.trim()}>
                <Group title="Light and dark" keywords="theme dark light auto system color mode">
                  <VisualRow
                    label="Appearance"
                    hint="Light, dark, or whatever the Mac is doing. Pages follow it too."
                  >
                    <div className="visual-choices" role="radiogroup" aria-label="Appearance">
                      {(
                        [
                          { id: 'light', label: 'Light' },
                          { id: 'dark', label: 'Dark' },
                          { id: 'system', label: 'Auto' }
                        ] as { id: ThemeMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.theme === opt.id}
                          className="visual-choice"
                          onClick={() => update({ theme: opt.id })}
                        >
                          <span className="visual-thumb" aria-hidden>
                            {opt.id === 'system' ? (
                              <>
                                <ThumbDrawing scheme="light" />
                                <ThumbDrawing scheme="dark" half />
                              </>
                            ) : (
                              <ThumbDrawing scheme={opt.id} />
                            )}
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </VisualRow>
                  <Row
                    label="Darken pages that stay light"
                    hint="Pages with no dark look of their own are darkened too."
                  >
                    <Toggle checked={s.forceDarkPages} onChange={(v) => update({ forceDarkPages: v })} />
                  </Row>
                </Group>

                <Group title="Window" keywords="card rounded corners edge to edge loading line progress bar">
                  <VisualRow
                    label="The page as a card"
                    hint="A little room around the page, with rounded corners."
                  >
                    <div className="visual-choices" role="radiogroup" aria-label="The page as a card">
                      {(
                        [
                          { card: true, label: 'As a card' },
                          { card: false, label: 'Edge to edge' }
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.label}
                          role="radio"
                          aria-checked={s.pageCard === opt.card}
                          className="visual-choice"
                          onClick={() => update({ pageCard: opt.card })}
                        >
                          <span className="visual-thumb" aria-hidden>
                            <ThumbDrawing scheme="current" flush={!opt.card} />
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </VisualRow>
                  <Row
                    label="Loading line along the page's top"
                    hint="A thin line shows how far a page has loaded."
                  >
                    <Toggle checked={s.loadingLine} onChange={(v) => update({ loadingLine: v })} />
                  </Row>
                </Group>

                <Group title="Trails" keywords="roomier taller rows high contrast text black white letters site icons favicons">
                  <Row
                    label="Roomier trails"
                    hint="Taller rows and slightly larger titles in the sidebar."
                  >
                    <Toggle checked={s.roomierTrails} onChange={(v) => update({ roomierTrails: v })} />
                  </Row>
                  <Row
                    label="High contrast text"
                    hint="Trail titles in black or white, instead of soft tint."
                  >
                    <Toggle checked={s.highContrastText} onChange={(v) => update({ highContrastText: v })} />
                  </Row>
                  <Row label="Trails show" hint="A letter or the site's icon.">
                    <div className="settings-segmented" role="radiogroup" aria-label="Trails show">
                      {(
                        [
                          { id: 'letters', label: 'Letters' },
                          { id: 'favicons', label: 'Site icons' }
                        ] as { id: TrailIconMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.trailIcons === opt.id}
                          className="settings-seg-btn"
                          onClick={() => update({ trailIcons: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Row>
                </Group>

                <Group title="Advanced" collapsible count={2} keywords="motion animations snappier reduce space switches">
                  <Row
                    label="Snappier profile switches"
                    hint="Shorter, quicker slide transitions when moving between profiles."
                  >
                    <Toggle checked={s.snappySpaces} onChange={(v) => update({ snappySpaces: v })} />
                  </Row>
                  <Row
                    label="Reduce animations"
                    hint="Minimizes motion across the sidebar, overlays, and edge slides."
                  >
                    <Toggle checked={s.reduceMotion} onChange={(v) => update({ reduceMotion: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('trails') && (
              <SettingsPage title={label('trails')} q={q.trim()}>
                <Group title="Opening & branching" keywords="new trail position top bottom cmd command click link same site folder">
                  <Row label="New trails appear at" hint="Where newly opened trails are added in the sidebar or folder.">
                    <div className="settings-segmented" role="radiogroup" aria-label="New trails appear at">
                      {(
                        [
                          { id: 'top', label: 'Top' },
                          { id: 'bottom', label: 'Bottom' }
                        ] as { id: NewTrailPosition; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.newTrailPosition === opt.id}
                          className="settings-seg-btn"
                          onClick={() => update({ newTrailPosition: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row label="⌘-click a link" hint="Also applies to middle-clicking links on a page.">
                    <select
                      value={s.cmdClickLink}
                      onChange={(e) => update({ cmdClickLink: e.target.value as CmdClickLinkMode })}
                    >
                      <option value="background">Background branch</option>
                      <option value="foreground">Open and switch to it</option>
                      <option value="new-trail">New trail</option>
                    </select>
                  </Row>
                  <Row
                    label="Same-site links"
                    hint="Choose whether clicking a link on the same site adds a child page or stays in place."
                  >
                    <select
                      value={s.sameSiteLinks}
                      onChange={(e) => update({ sameSiteLinks: e.target.value as SameSiteLinksMode })}
                    >
                      <option value="branch">Add to trail</option>
                      <option value="replace">Stay on same page</option>
                    </select>
                  </Row>
                  <Row
                    label="⌘T inside a folder"
                    hint="When you’re viewing a trail inside a folder, start new trails in that same folder."
                  >
                    <Toggle
                      checked={s.newTrailInActiveFolder}
                      onChange={(v) => update({ newTrailInActiveFolder: v })}
                    />
                  </Row>
                </Group>

                <Group title="Closing & clicks" keywords="close branch promote child middle click unload sidebar">
                  <Row
                    label="Closing a page with children"
                    hint="Applies to ⌘W and clicking ×. ⌥-click always does the opposite."
                  >
                    <select
                      value={s.defaultCloseMode}
                      onChange={(e) => update({ defaultCloseMode: e.target.value as 'page' | 'branch' })}
                    >
                      <option value="page">Promote oldest child</option>
                      <option value="branch">Close whole branch</option>
                    </select>
                  </Row>
                  <Row label="Middle-click a sidebar row" hint="Action when middle-clicking a page in the trails list.">
                    <select
                      value={s.middleClickRow}
                      onChange={(e) => update({ middleClickRow: e.target.value as MiddleClickRowMode })}
                    >
                      <option value="unload">Unload page</option>
                      <option value="close">Close page</option>
                      <option value="none">Do nothing</option>
                    </select>
                  </Row>
                </Group>

                <Group title="Folding" keywords="collapse fold today inactive accordion history">
                  <Row
                    label="Auto-collapse trails"
                    hint="Folds trails down to their top page automatically to keep the sidebar calm."
                  >
                    <select
                      value={s.autoFoldMode}
                      onChange={(e) => update({ autoFoldMode: e.target.value as AutoFoldMode })}
                    >
                      <option value="never">Never</option>
                      <option value="older">Not used today</option>
                      <option value="inactive">Inactive trails</option>
                    </select>
                  </Row>
                </Group>

                <Group title="Memory" keywords="unload ram warm background sleep audio music sound">
                  <Row
                    label="Background pages kept loaded"
                    hint="Pages beyond this limit unload to save memory and reload when you return."
                  >
                    <select value={s.warmPages} onChange={(e) => update({ warmPages: Number(e.target.value) })}>
                      {WARM_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n === 3 ? '3 (Default)' : `${n} ${n === 1 ? 'page' : 'pages'}`}
                        </option>
                      ))}
                    </select>
                  </Row>
                  <Row
                    label="Keep pages playing audio loaded"
                    hint="Prevents music, podcasts and calls from unloading while you browse other trails."
                  >
                    <Toggle checked={s.keepAudibleLoaded} onChange={(v) => update({ keepAudibleLoaded: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('browsing') && (
              <SettingsPage title={label('browsing')} q={q.trim()}>
                <Group
                  title="Searching"
                  keywords={`engine autocomplete privacy suggestions bangs keyword ${Object.values(SEARCH_ENGINES).map((e) => e.name).join(' ')}`}
                >
                  <Row label="Search with" hint="Where words that aren't an address go.">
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
                  <Row
                    label="Suggestions from your search engine"
                    hint={`What you type is sent to ${SEARCH_ENGINES[s.searchEngine].name} as you type.`}
                  >
                    <Toggle checked={s.searchSuggestions} onChange={(v) => update({ searchSuggestions: v })} />
                  </Row>
                  <SiteShortcutsEditor
                    shortcuts={s.siteShortcuts}
                    onChange={(siteShortcuts) => update({ siteShortcuts })}
                  />
                </Group>

                <Group title="Links" keywords="external mail slack profile branch command hint">
                  <Row
                    label="Open links from other apps in"
                    hint="Links you click in Mail, Slack and other apps start a new trail in this profile."
                  >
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
                  <Row
                    label="Show branch hint when holding ⌘"
                    hint="Marks the current row and cursor when holding ⌘ over a link."
                  >
                    <Toggle checked={s.showCmdHint} onChange={(v) => update({ showCmdHint: v })} />
                  </Row>
                </Group>

                <Group title="Pages" keywords="zoom scale font scroll position sso login auth hosts detour">
                  <Row
                    label="Page zoom"
                    hint="Where every site starts. ⌘+ and ⌘- are kept per site."
                  >
                    <ZoomStepper value={s.defaultZoom} onChange={(defaultZoom) => update({ defaultZoom })} />
                  </Row>
                  {customZoomHosts.length > 0 && (
                    <Row label="Sites with custom zoom" hint={customZoomHosts.join(', ')}>
                      <button className="settings-btn" onClick={() => update({ zoom: {} })}>
                        Reset all
                      </button>
                    </Row>
                  )}
                  <Row
                    label="Remember scroll position"
                    hint="Returns to where you left off when an unloaded page reloads."
                  >
                    <Toggle checked={s.restoreScroll} onChange={(v) => update({ restoreScroll: v })} />
                  </Row>
                </Group>

                <Group
                  title="Sign-in sites"
                  keywords="sso login auth hosts detour oauth"
                  hint="One per line, e.g. sso.yourcompany.com. Steps on these sites won't add pages to your trail."
                >
                  <Block label="Treat these sites as sign-in">
                    <textarea
                      value={hosts}
                      rows={4}
                      spellCheck={false}
                      placeholder="sso.yourcompany.com"
                      aria-label="Treat these sites as sign-in"
                      onChange={(e) => setHosts(e.target.value)}
                      onBlur={saveHosts}
                    />
                  </Block>
                </Group>

                <Group
                  title="Advanced"
                  collapsible
                  count={4}
                  keywords="shift return alternate engine suggestion existing trail fullscreen esc escape"
                >
                  <Row
                    label="Shift-Return searches with"
                    hint="Off: Shift-Return does what Return does."
                  >
                    <select
                      value={s.shiftReturnEngine ?? ''}
                      onChange={(e) =>
                        update({ shiftReturnEngine: (e.target.value || null) as SearchEngineId | null })
                      }
                    >
                      <option value="">Off</option>
                      {Object.entries(SEARCH_ENGINES).map(([id, e]) => (
                        <option key={id} value={id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </Row>
                  <Row
                    label="Return takes the top suggestion"
                    hint="Return goes to the place on top of the list, not a search for what you typed."
                  >
                    <Toggle
                      checked={s.returnTakesTopSuggestion}
                      onChange={(v) => update({ returnTakesTopSuggestion: v })}
                    />
                  </Row>
                  <Row
                    label="Go to a trail that has the page"
                    hint="A link from another app switches to that page instead of opening a new trail."
                  >
                    <Toggle checked={s.reuseExistingTrail} onChange={(v) => update({ reuseExistingTrail: v })} />
                  </Row>
                  <Row
                    label="Press Esc twice to leave full screen"
                    hint="Prevents a single Escape keypress from accidentally exiting full screen."
                  >
                    <Toggle checked={s.doubleEscFullscreen} onChange={(v) => update({ doubleEscFullscreen: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('profiles') && (
              <SettingsPage title={label('profiles')} q={q.trim()}>
                {[...spaces]
                  .sort((a, b) => a.order - b.order)
                  .map((sp) => (
                    <Profile
                      key={sp.id}
                      space={sp}
                      allSpaces={spaces}
                      sections={sections.filter((sec) => sec.spaceId === sp.id)}
                      canDelete={spaces.length > 1}
                      openIconKey={openIconKey}
                      setOpenIconKey={setOpenIconKey}
                    />
                  ))}
                <NewProfile />

                <Group
                  title="Spaces"
                  keywords="space section accordion default icon emoji spacing count button sidebar"
                  hint="Spaces organize folders and trails into distinct areas inside each profile."
                >
                  <Row
                    label="New trails stay in the active space"
                    hint="Pressing ⌘T while viewing a page inside a space opens the new trail in that space."
                  >
                    <Toggle
                      checked={s.newTrailInActiveSpace}
                      onChange={(v) => update({ newTrailInActiveSpace: v })}
                    />
                  </Row>
                  <Row
                    label="Keep only one space open"
                    hint="Expanding a space automatically collapses the other spaces in that profile."
                  >
                    <Toggle checked={s.singleOpenSpace} onChange={(v) => update({ singleOpenSpace: v })} />
                  </Row>
                  <Row
                    label="Default icon for new spaces"
                    hint="Click to pick a built-in icon or any emoji for newly created spaces."
                  >
                    <div className="settings-inline">
                      {s.defaultSpaceIcon && (
                        <button
                          className="icon-btn shortcut-reset-btn"
                          aria-label="Reset default space icon"
                          title="Reset to default Stack icon"
                          onClick={() => update({ defaultSpaceIcon: '' })}
                        >
                          <IconRotateClockwise size={13} stroke={1.75} aria-hidden />
                        </button>
                      )}
                      <SectionIconButton
                        icon={s.defaultSpaceIcon}
                        open={openIconKey === 'default-space-icon'}
                        onOpenChange={(next) => setOpenIconKey(next ? 'default-space-icon' : null)}
                        onPick={(val) => void update({ defaultSpaceIcon: val })}
                        className="settings-icon-pick-btn"
                      />
                    </div>
                  </Row>
                  <Row
                    label="Space separation"
                    hint="Vertical breathing room above each space in the sidebar."
                  >
                    <div className="settings-segmented" role="radiogroup" aria-label="Space separation">
                      {(
                        [
                          { id: 'compact', label: 'Compact' },
                          { id: 'comfortable', label: 'Comfortable' },
                          { id: 'spacious', label: 'Spacious' }
                        ] as { id: SpaceSpacingMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.spaceSpacing === opt.id}
                          className="settings-seg-btn"
                          onClick={() => update({ spaceSpacing: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row
                    label="Show trail count when collapsed"
                    hint="Displays how many trails are tucked inside a collapsed space."
                  >
                    <Toggle checked={s.showSpaceCounts} onChange={(v) => update({ showSpaceCounts: v })} />
                  </Row>
                  <Row
                    label="Show New Space button in sidebar"
                    hint="Keeps the quick New Space button beside Downloads at the bottom-left."
                  >
                    <Toggle checked={s.showNewSpaceButton} onChange={(v) => update({ showNewSpaceButton: v })} />
                  </Row>
                </Group>

                <div className="settings-foot" hidden={searching}>
                  <p className="settings-hint">
                    Each profile keeps its own spaces, folders and trails. Separate logins gives a profile its own
                    cookies, so you can stay signed in to different accounts.
                  </p>
                </div>
              </SettingsPage>
            )}

            {show('privacy') && (
              <SettingsPage title={label('privacy')} q={q.trim()}>
                <Group title="Blocking" keywords="ad block tracker ghostery">
                  <Row label="Block ads and trackers" hint="Built-in content blocking powered by Ghostery.">
                    <Toggle checked={s.adBlock} onChange={(v) => update({ adBlock: v })} />
                  </Row>
                </Group>
                <Group title="Browsing data" keywords="cookies cache storage sign out clear reset">
                  <Row label="Cached files and images" hint="Clears temporary web cache for the active profile.">
                    <button className="settings-btn" onClick={() => api.clearBrowsingData('cache')}>
                      Clear cache
                    </button>
                  </Row>
                  <Row
                    label="Cookies and site data"
                    hint="Signs you out of websites and clears stored site data for the active profile."
                  >
                    <button className="settings-btn" onClick={() => api.clearBrowsingData('site-data')}>
                      Clear data…
                    </button>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('extensions') && (
              <SettingsPage title={label('extensions')} q={q.trim()}>
                <Group
                  title="Installed"
                  keywords="chrome web store bitwarden 1password passwords add-ons"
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
              </SettingsPage>
            )}

            {show('shortcuts') && (
              <SettingsPage title={label('shortcuts')} q={q.trim()}>
                <Group title="Trackpad gestures" keywords="swipe back forward mouse wheel">
                  <Row
                    label="Two-finger swipe to navigate"
                    hint="Swipe left or right on a page to go back and forward along its trail."
                  >
                    <Toggle checked={s.swipeNavigation} onChange={(v) => update({ swipeNavigation: v })} />
                  </Row>
                  <Row
                    label="Swipe sidebar to switch profiles"
                    hint="Horizontal two-finger swipe over the sidebar moves between profiles."
                  >
                    <Toggle checked={s.swipeSpaces} onChange={(v) => update({ swipeSpaces: v })} />
                  </Row>
                </Group>
                {SHORTCUT_GROUPS_META.map((g, gi) => {
                  const defs = SHORTCUT_DEFS.filter((d) => d.group === g.id)
                  const isLast = gi === SHORTCUT_GROUPS_META.length - 1
                  const customCount = Object.keys(s.shortcuts).length
                  return (
                    <Group
                      key={g.id}
                      title={g.title}
                      keywords="shortcut hotkey keybinding edit customize"
                      hint={
                        gi === 0
                          ? 'Click any shortcut to record a new key combination. Press Backspace to clear, or Escape to cancel.'
                          : undefined
                      }
                    >
                      {defs.map((def) => {
                        const effective = resolveShortcut(def.id, s.shortcuts)
                        const isCustom = def.id in s.shortcuts
                        const isRec = recordingId === def.id
                        const notice = shortcutNotice?.id === def.id ? shortcutNotice.text : undefined
                        return (
                          <Row
                            key={def.id}
                            label={def.label}
                            hint={notice}
                          >
                            <div className="shortcut-controls">
                              {isCustom && !isRec && (
                                <button
                                  className="icon-btn shortcut-reset-btn"
                                  aria-label={`Reset ${def.label} shortcut to default`}
                                  title={`Reset to default (${formatAccelerator(def.defaultAccelerator)})`}
                                  onClick={() => resetShortcut(def.id)}
                                >
                                  <IconRotateClockwise size={13} stroke={1.75} aria-hidden />
                                </button>
                              )}
                              <button
                                className="settings-kbd shortcut-kbd-btn"
                                data-recording={isRec || undefined}
                                data-custom={isCustom || undefined}
                                data-empty={!effective || undefined}
                                title={isRec ? 'Press keys…' : 'Click to edit shortcut'}
                                onClick={() => setRecordingId(isRec ? null : def.id)}
                              >
                                {isRec ? (heldMods ? `${heldMods}…` : 'Press keys…') : formatAccelerator(effective)}
                              </button>
                            </div>
                          </Row>
                        )
                      })}
                      {isLast && (
                        <Row label="Switch profile" detail="Fixed to Control + number">
                          <kbd className="settings-kbd">⌃1–9</kbd>
                        </Row>
                      )}
                      {isLast && customCount > 0 && (
                        <Row
                          label="Reset keyboard shortcuts"
                          detail={`${customCount} custom ${customCount === 1 ? 'shortcut' : 'shortcuts'}`}
                        >
                          <button
                            className="settings-btn"
                            onClick={() => {
                              setRecordingId(null)
                              setShortcutNotice(null)
                              void update({ shortcuts: {} })
                            }}
                          >
                            Reset all
                          </button>
                        </Row>
                      )}
                    </Group>
                  )
                })}
              </SettingsPage>
            )}

            {show('about') && (
              <SettingsPage title={label('about')} q={q.trim()}>
                <Group title="Cooper" keywords="version electron chromium node license">
                  <Row label="Version" detail="A browser where every click continues a trail.">
                    <span className="settings-value">{info ? `v${info.version}` : '—'}</span>
                  </Row>
                  {info && (
                    <Row label="Engine" detail={`Chromium ${info.chrome} · Electron ${info.electron} · Node ${info.node}`} />
                  )}
                  <Row label="License">
                    <span className="settings-value">MIT</span>
                  </Row>
                </Group>
                <Group title="Data & storage" keywords="sqlite database folder stats">
                  {info && (
                    <Row
                      label="Saved library"
                      detail={`${info.counts.spaces} ${info.counts.spaces === 1 ? 'profile' : 'profiles'} · ${info.counts.sections} ${info.counts.sections === 1 ? 'space' : 'spaces'} · ${info.counts.folders} ${info.counts.folders === 1 ? 'folder' : 'folders'} · ${info.counts.trails} ${info.counts.trails === 1 ? 'trail' : 'trails'} · ${info.counts.nodes} ${info.counts.nodes === 1 ? 'page' : 'pages'}`}
                    />
                  )}
                  <Row label="Local data folder" hint="Trails, folders, settings and extensions are stored locally on this Mac.">
                    <button className="settings-btn" onClick={() => api.openDataFolder()}>
                      Open folder
                    </button>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {searching && <p className="settings-empty">No settings match “{q.trim()}”.</p>}
          </div>
        </section>
      </motion.div>
    </motion.div>
  )
}

/** One profile in Settings: its name, color, logins and spaces, as one group. */
function Profile({
  space,
  allSpaces,
  sections,
  canDelete,
  openIconKey,
  setOpenIconKey
}: {
  space: Space
  allSpaces: Space[]
  sections: SectionSummary[]
  canDelete: boolean
  openIconKey: string | null
  setOpenIconKey: (k: string | null) => void
}) {
  // Its name (or "profile" / one of its space names) keeps the whole profile card visible.
  const spaceNames = sections.map((sec) => sec.name).join(' ')
  const m = useMatch(space.name, `profile delete rename space section ${spaceNames}`)
  const rows = !m.q || m.hit || matches(m.q, 'Color') || matches(m.q, 'Separate cookies and logins') || matches(m.q, 'Spaces')
  const [name, setName] = useState(space.name)
  useEffect(() => setName(space.name), [space.name])
  const commit = () => {
    if (name.trim() && name.trim() !== space.name) void api.renameSpace(space.id, name.trim())
    else setName(space.name)
  }
  if (!m.show && !rows) return null
  return (
    <Search.Provider value={{ q: m.q, hit: m.hit }}>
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
            <IconTrashFilled size={14} aria-hidden />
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
        <div className="settings-row settings-row-visual profile-spaces-row">
          <div className="shortcut-head">
            <div className="settings-row-text">
              <span className="settings-row-label">Spaces</span>
              <span className="settings-row-hint">
                {sections.length === 0
                  ? 'No spaces in this profile yet'
                  : `${sections.length} ${sections.length === 1 ? 'space' : 'spaces'} in ${space.name}`}
              </span>
            </div>
            <button
              className="settings-btn"
              onClick={() => void api.createSection({ spaceId: space.id, stay: true })}
            >
              New space
            </button>
          </div>
          {sections.length > 0 && (
            <div className="profile-spaces-list">
              {sections.map((sec) => (
                <ProfileSpaceItem
                  key={sec.id}
                  section={sec}
                  allSpaces={allSpaces}
                  pickerOpen={openIconKey === `sec:${sec.id}`}
                  onPickerChange={(next) => setOpenIconKey(next ? `sec:${sec.id}` : null)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Search.Provider>
  )
}

function ProfileSpaceItem({
  section,
  allSpaces,
  pickerOpen,
  onPickerChange
}: {
  section: SectionSummary
  allSpaces: Space[]
  pickerOpen: boolean
  onPickerChange: (open: boolean) => void
}) {
  const [name, setName] = useState(section.name)
  useEffect(() => setName(section.name), [section.name])
  const commit = () => {
    const trimmed = name.trim()
    if (trimmed && trimmed !== section.name) void api.renameSection(section.id, trimmed)
    else setName(section.name)
  }
  const counts: string[] = []
  if (section.folderCount > 0) counts.push(`${section.folderCount} ${section.folderCount === 1 ? 'folder' : 'folders'}`)
  if (section.trailCount > 0) counts.push(`${section.trailCount} ${section.trailCount === 1 ? 'trail' : 'trails'}`)
  const hasItems = section.folderCount > 0 || section.trailCount > 0

  return (
    <div className="profile-space-item">
      <SectionIconButton
        sectionId={section.id}
        icon={section.icon}
        open={pickerOpen}
        onOpenChange={onPickerChange}
        className="profile-space-icon"
      />
      <input
        className="profile-space-name"
        value={name}
        spellCheck={false}
        aria-label={`Space name: ${section.name}`}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.stopPropagation()
            setName(section.name)
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur())
          }
        }}
      />
      <span className="profile-space-meta">{counts.length ? counts.join(' · ') : 'Empty'}</span>
      {allSpaces.length > 1 && (
        <select
          className="profile-space-move"
          aria-label={`Profile for ${section.name}`}
          title="Move space to another profile"
          value={section.spaceId}
          onChange={(e) => {
            if (e.target.value !== section.spaceId) void api.moveSection(section.id, e.target.value)
          }}
        >
          {[...allSpaces]
            .sort((a, b) => a.order - b.order)
            .map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name}
              </option>
            ))}
        </select>
      )}
      {hasItems && (
        <button
          className="settings-btn profile-space-ungroup"
          title="Remove space wrapper and keep all folders and trails"
          onClick={() => void api.ungroupSection(section.id)}
        >
          Ungroup
        </button>
      )}
      <button
        className="icon-btn shortcut-reset-btn"
        aria-label={`Delete ${section.name} space`}
        title={hasItems ? 'Delete space and its trails' : 'Delete empty space'}
        onClick={() => void api.deleteSection(section.id)}
      >
        <IconTrashFilled size={13} aria-hidden />
      </button>
    </div>
  )
}

/** One page's groups; under a search, titled by the page (and dropped by CSS when nothing in it matches). */
function SettingsPage({ title, q, children }: { title: string; q: string; children: React.ReactNode }) {
  return (
    <Search.Provider value={{ q, hit: !!q && matches(q, title) }}>
      <div className="settings-page">
        {q && <h2 className="settings-page-title">{title}</h2>}
        {children}
      </div>
    </Search.Provider>
  )
}

function Group({
  title,
  hint,
  keywords,
  collapsible,
  count,
  children
}: {
  title: string
  hint?: string
  /** Extra words a search should find this group by. */
  keywords?: string
  collapsible?: boolean
  count?: number
  children: React.ReactNode
}) {
  const m = useMatch(title, hint, keywords)
  const [expanded, setExpanded] = useState(!collapsible)
  const open = !collapsible || !!m.q || expanded
  return (
    <Search.Provider value={{ q: m.q, hit: m.hit }}>
      <div className="settings-group">
        {collapsible && !m.q ? (
          <button
            className="settings-group-toggle"
            aria-expanded={open}
            onClick={() => setExpanded((o) => !o)}
          >
            <IconChevronDown className="chev" data-open={open || undefined} size={13} stroke={2} aria-hidden />
            <span className="settings-group-title">{title}</span>
            {count !== undefined && <span className="settings-group-count">{count}</span>}
          </button>
        ) : (
          <h2 className="settings-group-title">{title}</h2>
        )}
        {open && <div className="settings-group-rows">{children}</div>}
        {open && hint && <p className="settings-hint">{hint}</p>}
      </div>
    </Search.Provider>
  )
}

/** A full-width row (a text box); found by its label. */
function Block({ label, children }: { label: string; children: React.ReactNode }) {
  if (!useMatch(label).show) return null
  return <div className="settings-row-block">{children}</div>
}

function NewProfile() {
  if (!useMatch('new profile add create').show) return null
  return (
    <div>
      <button className="settings-btn settings-btn-icon" onClick={() => api.createSpace(true)}>
        <IconPlus size={13} stroke={2} aria-hidden />
        New profile
      </button>
    </div>
  )
}

/**
 * A tiny drawing of the browser: the sidebar in the space's tint, the page
 * beside it. `scheme` picks light or dark colors, or "current" to follow the
 * app's own. `half` cuts it on a slant, so Auto can lay dark over light.
 */
function ThumbDrawing({
  scheme,
  half,
  flush
}: {
  scheme: 'light' | 'dark' | 'current'
  half?: boolean
  flush?: boolean
}) {
  return (
    <span
      className={`thumb-drawing thumb-scheme-${scheme}`}
      data-half={half || undefined}
      data-flush={flush || undefined}
    >
      <span className="thumb-side">
        <span />
        <span />
        <span />
      </span>
      <span className="thumb-page">
        <span />
        <span />
      </span>
    </span>
  )
}

/** Inline − 100% + stepper for default page zoom. */
function ZoomStepper({ value, onChange }: { value: number; onChange: (pct: number) => void }) {
  const idx = DEFAULT_ZOOM_OPTIONS.indexOf(value as (typeof DEFAULT_ZOOM_OPTIONS)[number])
  const prev =
    idx > 0
      ? DEFAULT_ZOOM_OPTIONS[idx - 1]
      : [...DEFAULT_ZOOM_OPTIONS].reverse().find((p) => p < value)
  const next =
    idx >= 0 && idx < DEFAULT_ZOOM_OPTIONS.length - 1
      ? DEFAULT_ZOOM_OPTIONS[idx + 1]
      : DEFAULT_ZOOM_OPTIONS.find((p) => p > value)
  return (
    <div className="settings-stepper" aria-label="Default page zoom">
      <button
        className="settings-step-btn"
        aria-label="Zoom out"
        disabled={prev === undefined}
        onClick={() => prev !== undefined && onChange(prev)}
      >
        <IconMinus size={12} stroke={2} aria-hidden />
      </button>
      <button
        className="settings-step-val"
        title="Click to reset to 100%"
        onClick={() => value !== 100 && onChange(100)}
      >
        {value}%
      </button>
      <button
        className="settings-step-btn"
        aria-label="Zoom in"
        disabled={next === undefined}
        onClick={() => next !== undefined && onChange(next)}
      >
        <IconPlus size={12} stroke={2} aria-hidden />
      </button>
    </div>
  )
}

/** Site shortcuts row + inline list and add form ("yt cats" → YouTube). */
function SiteShortcutsEditor({
  shortcuts,
  onChange
}: {
  shortcuts: SiteShortcut[]
  onChange: (next: SiteShortcut[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [kw, setKw] = useState('')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const m = useMatch(
    'Site shortcuts',
    'A word before your search sends it to that site: "yt cats"',
    shortcuts.map((s) => `${s.keyword} ${s.name}`).join(' ')
  )
  if (!m.show) return null

  const submit = () => {
    const keyword = kw.trim().toLowerCase().replace(/\s+/g, '')
    const cleanUrl = url.trim()
    if (!keyword || !cleanUrl) return
    const nextUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`
    const next: SiteShortcut = { keyword, name: name.trim() || keyword, url: nextUrl }
    onChange([...shortcuts.filter((x) => x.keyword !== keyword), next])
    setKw('')
    setName('')
    setUrl('')
    setAdding(false)
  }

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Site shortcuts</span>
          <span className="settings-row-hint">A word before your search sends it to that site: “yt cats”</span>
        </div>
        <button className="settings-btn" onClick={() => setAdding((a) => !a)}>
          {adding ? 'Done' : 'Add'}
        </button>
      </div>
      {adding && (
        <div className="shortcut-form">
          <input
            className="shortcut-input shortcut-kw"
            placeholder="Keyword (yt)"
            value={kw}
            spellCheck={false}
            aria-label="Shortcut keyword"
            onChange={(e) => setKw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <input
            className="shortcut-input shortcut-name"
            placeholder="Name (YouTube)"
            value={name}
            spellCheck={false}
            aria-label="Site name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <input
            className="shortcut-input shortcut-url"
            placeholder="URL with %s (https://youtube.com/results?search_query=%s)"
            value={url}
            spellCheck={false}
            aria-label="Search URL"
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <button className="settings-btn" disabled={!kw.trim() || !url.trim()} onClick={submit}>
            Save
          </button>
        </div>
      )}
      {shortcuts.length > 0 && (
        <div className="shortcut-list">
          {shortcuts.map((sc) => (
            <div key={sc.keyword} className="shortcut-item">
              <kbd className="settings-kbd">{sc.keyword}</kbd>
              <span className="shortcut-item-name">{sc.name}</span>
              <span className="shortcut-item-url">{sc.url}</span>
              <button
                className="icon-btn"
                aria-label={`Remove ${sc.name} shortcut`}
                onClick={() => onChange(shortcuts.filter((x) => x.keyword !== sc.keyword))}
              >
                <IconX size={12} stroke={2} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Stacked row: label + hint on top, visual thumbnails underneath. */
function VisualRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  if (!useMatch(label, hint).show) return null
  return (
    <div className="settings-row settings-row-visual">
      <div className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {hint && <span className="settings-row-hint">{hint}</span>}
      </div>
      {children}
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
  if (!useMatch(label, detail, hint).show) return null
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
