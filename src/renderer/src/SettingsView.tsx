import {
  IconAlertCircle,
  IconArrowRight,
  IconBinaryTreeFilled,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCloudFilled,
  IconCopy,
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconFolder,
  IconInfoCircle,
  IconInfoCircleFilled,
  IconKeyFilled,
  IconKeyboardFilled,
  IconLockFilled,
  IconMail,
  IconMinus,
  IconPaletteFilled,
  IconPlus,
  IconPuzzleFilled,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconSettingsFilled,
  IconShieldFilled,
  IconTrashFilled,
  IconUserFilled,
  IconWorldFilled,
  IconX
} from '@tabler/icons-react'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DEFAULT_ZOOM_OPTIONS,
  MAILTO_HANDLERS,
  SEARCH_ENGINES,
  WARM_OPTIONS,
  type AutoFoldMode,
  type ClearOnQuitMode,
  type CmdClickLinkMode,
  type ContactProfile,
  type DownloadsClickMode,
  type MailtoHandlerId,
  type MiddleClickRowMode,
  type NewTrailPosition,
  type PasswordManagerMode,
  type ProxyMode,
  type ProxyProtocol,
  type ProxySettings,
  type SameSiteLinksMode,
  type SearchEngineId,
  type Settings,
  type SitePermissionKind,
  type SiteShortcut,
  type SpaceSpacingMode,
  type StartupMode,
  type Colorway,
  type ThemeMode,
  type TrailIconMode
} from '../../shared/settings'
import {
  altClickLabel,
  deviceNoun,
  isMac,
  isWin,
  keychainName,
  modClickLabel,
  modCombo,
  primaryModLabel,
  systemName
} from '../../shared/platform'
import {
  defaultAcceleratorFor,
  eventToAccelerator,
  formatAccelerator,
  formatHeldModifiers,
  resolveShortcut,
  shortcutHint,
  SHORTCUT_DEFS,
  SHORTCUT_GROUPS_META,
  type ShortcutId,
  type ShortcutOverrides
} from '../../shared/shortcuts'
import type { SyncStatus } from '../../shared/sync'
import {
  SPACE_HUES,
  SPACE_VIVID_MAX,
  SPACE_VIVID_MIN,
  type AppInfo,
  type ClearDataScope,
  type ExtensionInfo,
  type ImportRecord,
  type PasswordVaultStatus,
  type PrivacyStats,
  type SavedPasswordSummary,
  type SectionSummary,
  type SettingsSection,
  type Space
} from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'
import { COLORWAY_TINT, oklchToSrgb, paintRoot, sidebarTextContrast } from './tint'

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
  { id: 'account', label: 'Account & Sync', icon: IconCloudFilled },
  { id: 'appearance', label: 'Appearance', icon: IconPaletteFilled },
  { id: 'trails', label: 'Trails', icon: IconBinaryTreeFilled },
  { id: 'browsing', label: 'Browsing', icon: IconWorldFilled },
  { id: 'profiles', label: 'Profiles & Spaces', icon: IconUserFilled },
  { id: 'privacy', label: 'Privacy', icon: IconShieldFilled, divide: true },
  { id: 'passwords', label: 'Passwords', icon: IconKeyFilled },
  { id: 'extensions', label: 'Extensions', icon: IconPuzzleFilled },
  { id: 'shortcuts', label: 'Keyboard & Mouse', icon: IconKeyboardFilled },
  { id: 'about', label: 'About', icon: IconInfoCircleFilled, divide: true }
]

/**
 * Search: every page renders at once and each row shows only if it matches.
 * A match on a page or group name keeps everything under it (`hit`).
 */
const Search = createContext({ q: '', hit: false })

/** Leaves a search for a page, scrolled to one of its groups when given. */
const GoTo = createContext<(page: Page, group?: string) => void>(() => {})

/** The page a group sits on, for its breadcrumb under a search. */
const PageOf = createContext<NavItem | null>(null)

/** The group a breadcrumb was clicked for, so a collapsed one arrives open. */
let arriveAt: string | null = null

const revealEase = [0.23, 1, 0.32, 1] as const

/**
 * Grows content in and out of a column instead of popping it. `gap` is the
 * parent's flex gap, pulled back while closed so the space doesn't jump.
 * `instant` skips the motion (search results should never animate).
 */
function Reveal({
  show,
  gap = 0,
  instant,
  className,
  children
}: {
  show: boolean
  gap?: number
  instant?: boolean
  className?: string
  children: React.ReactNode
}) {
  const reduce = document.documentElement.hasAttribute('data-reduce-motion')
  const closed = reduce
    ? { opacity: 0 }
    : { opacity: 0, height: 0, marginTop: -gap, overflow: 'hidden' as const }
  return (
    <AnimatePresence initial={false}>
      {show && (
        <m.div
          className={className}
          initial={closed}
          animate={{
            opacity: 1,
            height: 'auto',
            marginTop: 0,
            transitionEnd: { overflow: 'visible' }
          }}
          exit={closed}
          transition={{ duration: instant ? 0 : 0.2, ease: revealEase }}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  )
}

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
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null)
  const [sections, setSections] = useState<SectionSummary[]>([])
  const [hosts, setHosts] = useState('')
  const [customFilters, setCustomFilters] = useState('')
  const [privacyStats, setPrivacyStats] = useState<PrivacyStats | null>(null)
  const [vaultStatus, setVaultStatus] = useState<PasswordVaultStatus | null>(null)
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [loadingUnpacked, setLoadingUnpacked] = useState(false)
  const [reloadingExtId, setReloadingExtId] = useState<string | null>(null)
  const [extError, setExtError] = useState<string | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [lastImport, setLastImport] = useState<ImportRecord | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [page, setPage] = useState<Page>('general')
  const [q, setQ] = useState('')
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  const [heldMods, setHeldMods] = useState('')
  const [shortcutNotice, setShortcutNotice] = useState<{ id: ShortcutId; text: string } | null>(null)

  const lastSpaceSig = useRef('')
  const bodyRef = useRef<HTMLDivElement>(null)
  /** Matching rows per page while searching, read off what's rendered. */
  const [hits, setHits] = useState<Partial<Record<Page, number>>>({})
  /** A group to scroll to once the page it's on has rendered. */
  const pendingGroup = useRef<string | null>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'sync-status') {
          setSyncStatus(c.status)
          return
        }
        if (c.type !== 'settings-open') return
        setOpen(true)
        setPage(c.section ?? 'general')
        setQ('')
        setExtError(null)
        void Promise.all([
          api.getSettings(),
          api.getPrivacyStats(),
          api.getPasswordVaultStatus(),
          api.listExtensions(),
          api.listSections(),
          api.getAppInfo(),
          api.ready(),
          api.lastImport(),
          api.getSyncStatus()
        ]).then(([v, stats, vault, extList, secList, appInfo, snap, recentImport, syncSt]) => {
          setLastImport(recentImport)
          setSyncStatus(syncSt)
          setS(v)
          setHosts(v.signInHosts.join('\n'))
          setCustomFilters(v.adBlockCustomFilters)
          setPrivacyStats(stats)
          setVaultStatus(vault)
          setExts(extList)
          setSections(secList)
          setInfo(appInfo)
          setSpaces(snap.spaces)
          setActiveSpaceId(snap.activeSpaceId)
          lastSpaceSig.current =
            snap.activeSpaceId +
            '|' +
            snap.spaces.map((sp) => `${sp.id}:${sp.name}:${sp.hue}:${sp.vivid}:${+sp.isolated}:${sp.order}`).join(',') +
            '|' +
            snap.sections.map((sec) => `${sec.id}:${sec.name}:${sec.icon}:${sec.order}`).join(',')
        })
      }),
    []
  )

  // Profiles & Spaces change from here and from the sidebar; only re-render when those actually change.
  useEffect(
    () =>
      api.onState((snap) => {
        const sig =
          snap.activeSpaceId +
          '|' +
          snap.spaces.map((sp) => `${sp.id}:${sp.name}:${sp.hue}:${sp.vivid}:${+sp.isolated}:${sp.order}`).join(',') +
          '|' +
          snap.sections.map((sec) => `${sec.id}:${sec.name}:${sec.icon}:${sec.order}`).join(',')
        if (sig === lastSpaceSig.current) return
        lastSpaceSig.current = sig
        setSpaces(snap.spaces)
        setActiveSpaceId(snap.activeSpaceId)
        void api.listSections().then(setSections)
      }),
    []
  )

  // Tinted like the sidebar: the active space's hue, in the chosen colorway.
  const activeSpace = spaces.find((x) => x.id === activeSpaceId)
  const activeHue = activeSpace?.hue
  const activeVivid = activeSpace?.vivid
  useEffect(() => {
    if (activeHue !== undefined) paintRoot(activeHue, s?.colorway, activeVivid)
  }, [activeHue, activeVivid, s?.colorway])

  const update = async (patch: Partial<Settings>) => {
    const next = await api.updateSettings(patch)
    setS(next)
    return next
  }
  const saveHosts = () => update({ signInHosts: hosts.split(/[\s,]+/).filter(Boolean) })
  const saveCustomFilters = async () => {
    await update({ adBlockCustomFilters: customFilters })
    setPrivacyStats(await api.getPrivacyStats())
  }
  const close = () => {
    setRecordingId(null)
    void saveHosts()
    if (s && customFilters !== s.adBlockCustomFilters) void saveCustomFilters()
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
    if (accel === defaultAcceleratorFor(id)) delete next[id]
    else next[id] = accel
    void update({ shortcuts: next })
    if (conflictLabel) setShortcutNotice({ id, text: `Moved from “${conflictLabel}”` })
    else setShortcutNotice(null)
  }

  const resetShortcut = (id: ShortcutId) => {
    if (!s) return
    const defAccel = defaultAcceleratorFor(id)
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

  const applyShortcutRef = useRef(applyShortcut)
  applyShortcutRef.current = applyShortcut
  const qRef = useRef(q)
  qRef.current = q
  const recordingIdRef = useRef(recordingId)
  recordingIdRef.current = recordingId
  const closeRef = useRef(close)
  closeRef.current = close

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
        applyShortcutRef.current(recordingId, '')
        stop()
        return
      }
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift' || e.key === 'CapsLock') {
        setHeldMods(formatHeldModifiers(e))
        return
      }
      const accel = eventToAccelerator(e)
      if (!accel) {
        setShortcutNotice({
          id: recordingId,
          text: isMac() ? 'Include ⌘, ⌥, or ⌃ (or use F1–F24)' : 'Include Ctrl or Alt (or use F1–F24)'
        })
        return
      }
      applyShortcutRef.current(recordingId, accel)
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
  }, [open, recordingId])

  useEffect(() => {
    if (!open) return
    // Esc clears a search first, then closes (ignored while recording a shortcut).
    const onKey = (e: KeyboardEvent) => {
      if (recordingIdRef.current || e.key !== 'Escape') return
      if (qRef.current) setQ('')
      else closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const searchingNow = open && !!s && q.trim() !== ''
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!searchingNow || !body) {
      setHits((cur) => (Object.keys(cur).length ? {} : cur))
      return
    }
    // Rows hide themselves as the search narrows, so count what's left in each page.
    const count = () => {
      const next: Partial<Record<Page, number>> = {}
      body.querySelectorAll<HTMLElement>('.settings-page[data-page]').forEach((pageEl) => {
        let n = 0
        pageEl.querySelectorAll<HTMLElement>('.settings-row, .settings-row-block').forEach((row) => {
          if (!row.parentElement?.closest('.settings-row, .settings-row-block')) n++
        })
        n += pageEl.querySelectorAll(':scope > div > .settings-btn').length
        if (n) next[pageEl.dataset.page as Page] = n
      })
      setHits((cur) => {
        const a = Object.entries(cur)
        const same = a.length === Object.keys(next).length && a.every(([k, v]) => next[k as Page] === v)
        return same ? cur : next
      })
    }
    count()
    const mo = new MutationObserver(count)
    mo.observe(body, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [searchingNow])

  useLayoutEffect(() => {
    const title = pendingGroup.current
    if (!title || q) return
    pendingGroup.current = null
    const el = bodyRef.current?.querySelector<HTMLElement>(`.settings-group[data-title="${CSS.escape(title)}"]`)
    el?.scrollIntoView({ block: 'start' })
  }, [page, q])

  const goTo = (id: Page, group?: string) => {
    pendingGroup.current = group ?? null
    arriveAt = group ?? null
    setQ('')
    setPage(id)
  }

  if (!open || !s) return null

  const searching = q.trim() !== ''
  const title = searching ? 'Results' : NAV_ITEMS.find((p) => p.id === page)!.label
  const show = (id: Page) => searching || page === id
  const customZoomHosts = Object.keys(s.zoom)

  return (
    <LazyMotion features={domAnimation}>
      <m.div
        className="palette-backdrop settings-backdrop"
        onMouseDown={(e) => e.target === e.currentTarget && close()}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.12 }}
      >
        <m.div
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
          {NAV_ITEMS.map(({ id, label: navLabel, icon: Icon, divide }) => {
            const n = searching ? (hits[id] ?? 0) : undefined
            return (
              <div key={id} className="settings-nav-slot">
                {divide && <div className="settings-nav-sep" role="separator" />}
                <button
                  className="settings-nav-item"
                  aria-current={!searching && page === id ? 'page' : undefined}
                  data-no-hits={n === 0 || undefined}
                  onClick={() => goTo(id)}
                >
                  <Icon size={16} aria-hidden />
                  <span className="settings-nav-label">{navLabel}</span>
                  {!!n && (
                    <span className="settings-nav-count" aria-label={`${n} ${n === 1 ? 'match' : 'matches'}`}>
                      {n}
                    </span>
                  )}
                </button>
              </div>
            )
          })}
        </nav>

        <section className="settings-main">
          <header className="settings-head">
            <h1 id="settings-title">{title}</h1>
            <button className="icon-btn" aria-label="Close settings" onClick={close}>
              <IconX size={14} stroke={1.75} aria-hidden />
            </button>
          </header>

          <GoTo.Provider value={goTo}>
          <div
            className="settings-body"
            ref={bodyRef}
            key={searching ? 'search' : page}
            data-searching={searching || undefined}
          >
            {show('general') && (
              <SettingsPage id="general" q={q.trim()}>
                <Group title="Your browser" keywords="default external links mail slack email mailto gmail fastmail outlook proton hey import chrome arc safari firefox bookmarks history migrate">
                  <Row
                    label="Open links from other apps"
                    info="Make Cooper the browser Mail, Slack and other apps send links to."
                    hint={
                      info?.isDefaultBrowser
                        ? 'Cooper is set as your default browser.'
                        : 'Make Cooper your default browser.'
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
                    hint="Where mailto links take you."
                    info={`Pick a webmail like Gmail to write emails in a new trail, instead of opening ${isMac() ? "your Mac’s" : "the default"} mail app.`}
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
                  <Row
                    label="Bring things over"
                    hint="Bookmarks, pins, and history from another browser."
                    info="Reads locally from Chrome, Arc, Brave, Edge, Firefox, Zen, or exported HTML, CSV, JSON, and Safari files. Nothing in the other browser changes."
                  >
                    <div className="settings-inline">
                      {lastImport && (
                        <button
                          className="settings-btn"
                          title={`Undo the import from ${lastImport.label}`}
                          onClick={async () => {
                            if (await api.undoLastImport()) setLastImport(await api.lastImport())
                          }}
                        >
                          Undo Last Import
                        </button>
                      )}
                      <button className="settings-btn" onClick={() => void api.openWelcome('import')}>
                        Import…
                      </button>
                    </div>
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
                  <Row
                    label="Ask where to save each file"
                    hint="Show a save dialog for every download."
                    info="Show a save dialog before starting every download, so you can pick the name and folder each time."
                  >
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
                    hint={`Ask before ${isMac() ? '⌘Q or ' : ''}Quit Cooper closes the browser.`}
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
                    hint="Keep the downloads button in the sidebar."
                    info="When off, the downloads button only appears once you have downloads."
                  >
                    <Toggle
                      checked={s.alwaysShowDownloadsButton}
                      onChange={(v) => update({ alwaysShowDownloadsButton: v })}
                    />
                  </Row>
                  <Row
                    label="Open downloads list automatically"
                    hint="Open the popover when a download starts."
                    info="Pops up the downloads popover as soon as a new download starts, so you can follow its progress."
                  >
                    <Toggle checked={s.autoOpenDownloads} onChange={(v) => update({ autoOpenDownloads: v })} />
                  </Row>
                  <Row
                    label="Open Downloads"
                    hint="What the downloads button opens."
                    info="Choose what clicking the downloads button in the sidebar opens."
                  >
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

            {show('account') && (
              <SettingsPage id="account" q={q.trim()}>
                <AccountSyncSection status={syncStatus} onChange={setSyncStatus} />
              </SettingsPage>
            )}

            {show('appearance') && (
              <SettingsPage id="appearance" q={q.trim()}>
                <Group title="Light and dark" keywords="theme dark light auto system color mode">
                  <VisualRow
                    label="Appearance"
                    hint={`Light, dark, or match ${isMac() ? 'the Mac' : systemName()}.`}
                    info={`Light, dark, or whatever ${isMac() ? 'the Mac' : systemName()} is doing. Pages follow it too.`}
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
                  <VisualRow
                    label="Colorway"
                    hint="How strongly each profile's color tints Cooper."
                  >
                    <div className="visual-choices" role="radiogroup" aria-label="Colorway">
                      {(
                        [
                          { id: 'vivid', label: 'Vivid', tint: 1 },
                          { id: 'soft', label: 'Soft', tint: 0.3 }
                        ] as { id: Colorway; label: string; tint: number }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.colorway === opt.id}
                          className="visual-choice"
                          onClick={() => update({ colorway: opt.id })}
                        >
                          <span className="visual-thumb" aria-hidden>
                            <ThumbDrawing scheme="current" tint={opt.tint} />
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </VisualRow>
                  {activeSpace && (
                    <SpaceColor
                      space={activeSpace}
                      label={`Color for ${activeSpace.name}`}
                      hint="Each profile has its own color."
                      info="Each profile has its own color. Change the others in Profiles & Spaces."
                      colorway={s.colorway}
                    />
                  )}
                  <Row
                    label="Darken pages that stay light"
                    hint="Darken pages without a dark look."
                    info="In dark mode, pages with no dark look of their own are darkened too."
                  >
                    <Toggle checked={s.forceDarkPages} onChange={(v) => update({ forceDarkPages: v })} />
                  </Row>
                </Group>

                <Group title="Window" keywords="card rounded corners edge to edge loading line progress bar">
                  <VisualRow
                    label="The page as a card"
                    hint="Room around the page, rounded corners."
                    info="Leaves a little room around the page and rounds its corners, instead of running edge to edge."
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
                    hint="Taller rows in the sidebar."
                    info="Taller rows and slightly larger titles in the sidebar."
                  >
                    <Toggle checked={s.roomierTrails} onChange={(v) => update({ roomierTrails: v })} />
                  </Row>
                  <Row
                    label="High contrast text"
                    hint="Black or white trail titles."
                    info="Trail titles in black or white, instead of the soft tint of the profile color."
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
                    hint="Quicker slides between profiles."
                    info="Shorter, quicker slide transitions when moving between profiles."
                  >
                    <Toggle checked={s.snappySpaces} onChange={(v) => update({ snappySpaces: v })} />
                  </Row>
                  <Row
                    label="Reduce animations"
                    hint="Less motion across Cooper."
                    info="Minimizes motion across the sidebar, overlays, and edge slides."
                  >
                    <Toggle checked={s.reduceMotion} onChange={(v) => update({ reduceMotion: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('trails') && (
              <SettingsPage id="trails" q={q.trim()}>
                <Group title="Opening & branching" keywords="new trail position top bottom cmd command click link same site folder">
                  <Row
                    label="New trails appear at"
                    hint="Where new trails are added."
                    info="Where newly opened trails are added in the sidebar or folder."
                  >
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
                  <Row
                    label={`${modClickLabel()} a link`}
                    hint="Also applies to middle-clicks."
                    info={`What ${modClickLabel()}ing a link does. Also applies to middle-clicking links on a page.`}
                  >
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
                    hint="Add a child page or stay in place."
                    info="Choose whether clicking a link on the same site adds a child page to your trail or stays in place."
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
                    label={`${modCombo('T')} inside a folder`}
                    hint="Start new trails in the current folder."
                    info="When you’re viewing a trail inside a folder, start new trails in that same folder."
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
                    hint={`For ${modCombo('W')} and ×. ${altClickLabel()} does the opposite.`}
                    info={`Applies to ${modCombo('W')} and clicking ×. ${altClickLabel()} always does the opposite.`}
                  >
                    <select
                      value={s.defaultCloseMode}
                      onChange={(e) => update({ defaultCloseMode: e.target.value as 'page' | 'branch' })}
                    >
                      <option value="page">Promote oldest child</option>
                      <option value="branch">Close whole branch</option>
                    </select>
                  </Row>
                  <Row
                    label="Middle-click a sidebar row"
                    hint="Middle-click on a page in the trails list."
                    info="What happens when you middle-click a page in the trails list."
                  >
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
                    hint="Fold trails down to their top page."
                    info="Folds trails down to their top page automatically to keep the sidebar calm."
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
                    hint="Extra pages unload to save memory."
                    info="Pages beyond this limit unload to save memory and reload when you return."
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
                    hint="Keep music and calls from unloading."
                    info="Prevents music, podcasts and calls from unloading while you browse other trails."
                  >
                    <Toggle checked={s.keepAudibleLoaded} onChange={(v) => update({ keepAudibleLoaded: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('browsing') && (
              <SettingsPage id="browsing" q={q.trim()}>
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

                <Group title="Links" keywords="external mail slack profile branch command hint shift peek preview">
                  <Row
                    label="Shift-click links to peek"
                    hint="Preview a link without leaving your trail."
                    info={`Opens a floating preview over the current page without leaving your trail. Press Esc to dismiss or ${modCombo('O')} to expand.`}
                  >
                    <Toggle checked={s.shiftClickPeek} onChange={(v) => update({ shiftClickPeek: v })} />
                  </Row>
                  <Row
                    label="Open links from other apps in"
                    hint="Profile for links from Mail, Slack and more."
                    info="Links you click in Mail, Slack and other apps start a new trail in this profile."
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
                    label={`Show branch hint when holding ${primaryModLabel()}`}
                    hint={`Mark where a ${modClickLabel()} will branch.`}
                    info={`Marks the current row and cursor when holding ${primaryModLabel()} over a link, so you can see where the new page will go.`}
                  >
                    <Toggle checked={s.showCmdHint} onChange={(v) => update({ showCmdHint: v })} />
                  </Row>
                </Group>

                <Group title="Pages" keywords="zoom scale font scroll position sso login auth hosts detour floating video pip picture in picture">
                  <Row
                    label="Page zoom"
                    hint="Where every site starts."
                    info={`Where every site starts. ${modCombo('+')} and ${modCombo('-')} are kept per site.`}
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
                    hint="Return to where you left off."
                    info="Returns to where you left off when an unloaded page reloads."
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
                    hint="Return opens the top suggestion."
                    info="Return goes to the place on top of the list, not a search for what you typed."
                  >
                    <Toggle
                      checked={s.returnTakesTopSuggestion}
                      onChange={(v) => update({ returnTakesTopSuggestion: v })}
                    />
                  </Row>
                  <Row
                    label="Go to a trail that has the page"
                    hint="Switch to an open page instead."
                    info="A link from another app switches to that page if it’s already open, instead of opening a new trail."
                  >
                    <Toggle checked={s.reuseExistingTrail} onChange={(v) => update({ reuseExistingTrail: v })} />
                  </Row>
                  <Row
                    label="Picture-in-Picture"
                    hint="Play video in a floating window above other apps."
                    info={`Press ${shortcutHint('toggleFloatingVideo', s.shortcuts) || formatAccelerator(defaultAcceleratorFor('toggleFloatingVideo'))} to float a video or return it to its tab.`}
                  >
                    <Toggle checked={s.pictureInPicture} onChange={(v) => update({ pictureInPicture: v })} />
                  </Row>
                  {s.pictureInPicture && (
                    <Row
                      label="Open Picture-in-Picture automatically"
                      hint="Float playing video when you switch tabs or apps."
                    >
                      <Toggle checked={s.floatingVideo} onChange={(v) => update({ floatingVideo: v })} />
                    </Row>
                  )}
                  <Row
                    label="Press Esc twice to leave full screen"
                    hint="Stop Escape exiting full screen by accident."
                    info="Prevents a single Escape keypress from accidentally exiting full screen."
                  >
                    <Toggle checked={s.doubleEscFullscreen} onChange={(v) => update({ doubleEscFullscreen: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('profiles') && (
              <SettingsPage id="profiles" q={q.trim()}>
                {[...spaces]
                  .sort((a, b) => a.order - b.order)
                  .map((sp) => (
                    <Profile
                      key={sp.id}
                      space={sp}
                      allSpaces={spaces}
                      sections={sections.filter((sec) => sec.spaceId === sp.id)}
                      canDelete={spaces.length > 1}
                      colorway={s.colorway}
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
                    hint={`${modCombo('T')} opens in the current space.`}
                    info={`Pressing ${modCombo('T')} while viewing a page inside a space opens the new trail in that space.`}
                  >
                    <Toggle
                      checked={s.newTrailInActiveSpace}
                      onChange={(v) => update({ newTrailInActiveSpace: v })}
                    />
                  </Row>
                  <Row
                    label="Keep only one space open"
                    hint="Opening a space collapses the others."
                    info="Expanding a space automatically collapses the other spaces in that profile."
                  >
                    <Toggle checked={s.singleOpenSpace} onChange={(v) => update({ singleOpenSpace: v })} />
                  </Row>
                  <Row
                    label="Space separation"
                    hint="Room above each space in the sidebar."
                    info="Vertical breathing room above each space in the sidebar."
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
                    hint="Trail count on collapsed spaces."
                    info="Displays how many trails are tucked inside a collapsed space."
                  >
                    <Toggle checked={s.showSpaceCounts} onChange={(v) => update({ showSpaceCounts: v })} />
                  </Row>
                  <Row
                    label="Show New Space button in sidebar"
                    hint="New Space button beside Downloads."
                    info="Keeps the quick New Space button beside Downloads at the bottom-left of the sidebar."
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
              <SettingsPage id="privacy" q={q.trim()}>
                <PrivacySection
                  s={s}
                  spaces={spaces}
                  activeSpaceId={activeSpaceId}
                  stats={privacyStats}
                  customFilters={customFilters}
                  onCustomFiltersChange={setCustomFilters}
                  onSaveCustomFilters={saveCustomFilters}
                  onUpdate={update}
                  onSettingsReplaced={setS}
                  onRefreshStats={async () => setPrivacyStats(await api.getPrivacyStats())}
                />
              </SettingsPage>
            )}

            {show('passwords') && (
              <SettingsPage id="passwords" q={q.trim()}>
                <PasswordsSection
                  s={s}
                  status={vaultStatus}
                  extensions={exts}
                  onUpdate={update}
                  onRefreshStatus={async () => setVaultStatus(await api.getPasswordVaultStatus())}
                  onOpenExtensions={() => {
                    setQ('')
                    setPage('extensions')
                  }}
                />
              </SettingsPage>
            )}

            {show('extensions') && (
              <SettingsPage id="extensions" q={q.trim()}>
                <Group
                  title="Installed"
                  keywords="chrome web store unpacked local developer folder manifest reload bitwarden 1password passwords add-ons"
                  hint="Install from the Chrome Web Store with “Add to Chrome”, or load a local unpacked extension folder. Bitwarden works; 1Password’s extension needs its desktop app connection, which isn’t supported."
                >
                  {exts.length === 0 && <Row label="No extensions yet" muted />}
                  {exts.map((x) => {
                    const shortPath = x.path?.replace(/^\/Users\/[^/]+/, '~')
                    const detail =
                      x.version && shortPath ? `${x.version} · ${shortPath}` : x.version || shortPath || undefined
                    return (
                      <Row
                        key={x.id}
                        label={x.name}
                        badge={x.unpacked ? 'Unpacked' : undefined}
                        detail={detail}
                        hint={x.error}
                        hintError={!!x.error}
                      >
                        <div className="settings-inline">
                          {x.unpacked && (
                            <>
                              <button
                                className="icon-btn"
                                title="Open extension folder"
                                aria-label={`Open folder for ${x.name}`}
                                onClick={() => void api.revealExtension(x.id)}
                              >
                                <IconFolder size={14} stroke={1.75} aria-hidden />
                              </button>
                              <button
                                className="icon-btn"
                                title="Reload extension"
                                aria-label={`Reload ${x.name}`}
                                disabled={reloadingExtId === x.id}
                                onClick={async () => {
                                  setExtError(null)
                                  setReloadingExtId(x.id)
                                  try {
                                    const res = await api.reloadExtension(x.id)
                                    setExts(res.extensions)
                                  } finally {
                                    setReloadingExtId(null)
                                  }
                                }}
                              >
                                <IconRefresh size={14} stroke={1.75} aria-hidden />
                              </button>
                            </>
                          )}
                          <button
                            className="settings-btn"
                            onClick={async () => {
                              setExtError(null)
                              setExts(await api.removeExtension(x.id))
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      </Row>
                    )
                  })}
                </Group>

                <Group title="Add extensions" keywords="chrome web store load unpacked local developer folder manifest">
                  <Row
                    label="Chrome Web Store"
                    hint="Browse and install extensions."
                    info="Browse and install extensions from Google’s Chrome Web Store."
                  >
                    <button className="settings-btn" onClick={() => api.openWebStore()}>
                      Get extensions…
                    </button>
                  </Row>
                  <Row
                    label="Unpacked extension"
                    info="Load a local folder containing a manifest.json file. Reloaded automatically on launch."
                    hint={
                      extError ??
                      'Load a local extension folder.'
                    }
                    hintError={!!extError}
                  >
                    <button
                      className="settings-btn"
                      disabled={loadingUnpacked}
                      onClick={async () => {
                        setExtError(null)
                        setLoadingUnpacked(true)
                        try {
                          const res = await api.loadUnpackedExtension()
                          setExts(res.extensions)
                          if (res.error) setExtError(res.error)
                        } finally {
                          setLoadingUnpacked(false)
                        }
                      }}
                    >
                      Load unpacked…
                    </button>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('shortcuts') && (
              <SettingsPage id="shortcuts" q={q.trim()}>
                <Group title="Trackpad gestures" keywords="swipe back forward mouse wheel">
                  <Row
                    label="Two-finger swipe to navigate"
                    hint="Swipe to go back and forward."
                    info="Swipe left or right on a page to go back and forward along its trail."
                  >
                    <Toggle checked={s.swipeNavigation} onChange={(v) => update({ swipeNavigation: v })} />
                  </Row>
                  <Row
                    label="Swipe sidebar to switch profiles"
                    hint="Swipe the sidebar to switch profiles."
                    info="Horizontal two-finger swipe over the sidebar moves between profiles."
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
                                  title={`Reset to default (${formatAccelerator(defaultAcceleratorFor(def.id))})`}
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
                          <kbd className="settings-kbd">{isMac() ? '⌃1–9' : 'Ctrl+1–9'}</kbd>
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
              <SettingsPage id="about" q={q.trim()}>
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
                  <Row label="Welcome guide" hint="Revisit the quick start, browser import, and shortcuts.">
                    <button className="settings-btn" onClick={() => void api.openWelcome('welcome')}>
                      Show…
                    </button>
                  </Row>
                </Group>
                <Group title="Data & storage" keywords="sqlite database folder stats">
                  {info && (
                    <Row
                      label="Saved library"
                      detail={`${info.counts.spaces} ${info.counts.spaces === 1 ? 'profile' : 'profiles'} · ${info.counts.sections} ${info.counts.sections === 1 ? 'space' : 'spaces'} · ${info.counts.folders} ${info.counts.folders === 1 ? 'folder' : 'folders'} · ${info.counts.trails} ${info.counts.trails === 1 ? 'trail' : 'trails'} · ${info.counts.nodes} ${info.counts.nodes === 1 ? 'page' : 'pages'}`}
                    />
                  )}
                  <Row
                    label="Local data folder"
                    hint={`Everything is stored on this ${deviceNoun()}.`}
                    info={`Trails, folders, settings and extensions are stored locally on this ${deviceNoun()}.`}
                  >
                    <button className="settings-btn" onClick={() => api.openDataFolder()}>
                      Open folder
                    </button>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {searching && <p className="settings-empty">No settings match “{q.trim()}”.</p>}
          </div>
          </GoTo.Provider>
        </section>
        </m.div>
      </m.div>
    </LazyMotion>
  )
}

/** One profile in Settings: its name, color, logins and spaces, as one group. */
function Profile({
  space,
  allSpaces,
  sections,
  canDelete,
  colorway
}: {
  space: Space
  allSpaces: Space[]
  sections: SectionSummary[]
  canDelete: boolean
  colorway: Colorway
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
        <SpaceColor space={space} label="Color" colorway={colorway} />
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
  allSpaces
}: {
  section: SectionSummary
  allSpaces: Space[]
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

/**
 * One page's groups. Under a search each group carries a "Page › Group" breadcrumb; the page's
 * own title only shows (by CSS) when rows sit outside any group. Dropped when nothing matches.
 */
function SettingsPage({ id, q, children }: { id: Page; q: string; children: React.ReactNode }) {
  const item = NAV_ITEMS.find((p) => p.id === id)!
  return (
    <PageOf.Provider value={item}>
      <Search.Provider value={{ q, hit: !!q && matches(q, item.label) }}>
        <div className="settings-page" data-page={id}>
          {q && <Crumb page={item} />}
          {children}
        </div>
      </Search.Provider>
    </PageOf.Provider>
  )
}

/** "Page › Group →" over a search result; clicking leaves the search for that spot. */
function Crumb({ page, group }: { page: NavItem; group?: string }) {
  const goTo = useContext(GoTo)
  const Icon = page.icon
  return (
    <h2 className={group ? 'settings-crumb-wrap' : 'settings-crumb-wrap settings-page-title'}>
      <button className="settings-crumb" onClick={() => goTo(page.id, group)}>
        <Icon size={13} aria-hidden />
        <span>{page.label}</span>
        {group && (
          <>
            <IconChevronRight className="settings-crumb-sep" size={11} stroke={2.5} aria-hidden />
            <span>{group}</span>
          </>
        )}
        <IconArrowRight className="settings-crumb-go" size={12} stroke={2} aria-hidden />
      </button>
    </h2>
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
  const page = useContext(PageOf)
  const [expanded, setExpanded] = useState(!collapsible || arriveAt === title)
  const open = !collapsible || !!m.q || expanded
  // Opening or closing because the search changed is instant; only clicks animate.
  const lastQ = useRef(m.q)
  const searchChanged = lastQ.current !== m.q
  useEffect(() => {
    lastQ.current = m.q
  }, [m.q])
  return (
    <Search.Provider value={{ q: m.q, hit: m.hit }}>
      <div className="settings-group" data-title={title}>
        {m.q && page ? (
          <Crumb page={page} group={title} />
        ) : collapsible ? (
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
        <Reveal show={open} gap={8} instant={searchChanged} className="settings-group-body">
          <div className="settings-group-rows">{children}</div>
          {hint && <p className="settings-hint">{hint}</p>}
        </Reveal>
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
  flush,
  tint
}: {
  scheme: 'light' | 'dark' | 'current'
  half?: boolean
  flush?: boolean
  /** Draw it in this colorway instead of the current one. */
  tint?: number
}) {
  return (
    <span
      className={`thumb-drawing thumb-scheme-${scheme}`}
      style={tint === undefined ? undefined : ({ '--tint': tint } as React.CSSProperties)}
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

const isPresetColor = (space: Space) =>
  space.vivid === 1 && (SPACE_HUES as readonly number[]).includes(Math.round(space.hue))

/** A profile's color: the presets, or a custom one from the color field. */
function SpaceColor({
  space,
  label,
  hint,
  info,
  colorway
}: {
  space: Space
  label: string
  hint?: string
  info?: string
  colorway: Colorway
}) {
  const preset = isPresetColor(space)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <Row label={label} hint={hint} info={info}>
      <div className="profile-colors" role="radiogroup" aria-label={label}>
        {SPACE_HUES.map((hue) => (
          <button
            key={hue}
            role="radio"
            aria-checked={preset && Math.round(space.hue) === hue}
            aria-label={`Hue ${hue}`}
            className="profile-color"
            onClick={() => {
              setOpen(false)
              void api.setSpaceColor(space.id, hue, 1)
            }}
          >
            <SpaceOrb hue={hue} />
          </button>
        ))}
        <button
          ref={anchor}
          role="radio"
          aria-checked={!preset}
          aria-label="Custom color"
          aria-haspopup="dialog"
          aria-expanded={open}
          className="profile-color"
          onClick={() => {
            // Step off the preset so the field opens on something custom.
            if (!open && preset) void api.setSpaceColor(space.id, space.hue + 18, 1)
            setOpen((o) => !o)
          }}
        >
          {preset ? <span className="hue-wheel" /> : <SpaceOrb hue={Math.round(space.hue)} />}
        </button>
      </div>
      {createPortal(
        <MotionConfig reducedMotion="user">
          <AnimatePresence>
            {open && (
              <ColorField
                space={space}
                colorway={colorway}
                anchor={anchor}
                onClose={(focus) => {
                  setOpen(false)
                  if (focus) anchor.current?.focus()
                }}
              />
            )}
          </AnimatePresence>
        </MotionConfig>,
        document.body
      )}
    </Row>
  )
}

const FIELD_W = 240
const FIELD_H = 132
const POP_W = 264
// Lands on a preset hue when within this many degrees of it.
const DETENT = 4
const snapHue = (h: number) =>
  SPACE_HUES.find((p) => Math.abs(((h - p + 540) % 360) - 180) <= DETENT) ?? ((Math.round(h) % 360) + 360) % 360

/**
 * Hue across, vividness up; lightness never moves, so whatever is picked,
 * text on the sidebar keeps its contrast. The badge shows it, measured.
 */
function ColorField({
  space,
  colorway,
  anchor,
  onClose
}: {
  space: Space
  colorway: Colorway
  anchor: React.RefObject<HTMLButtonElement | null>
  onClose: (focus: boolean) => void
}) {
  const [hue, setHue] = useState(Math.round(space.hue))
  const [vivid, setVivid] = useState(space.vivid)
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null)
  const pop = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  const contrast = sidebarTextContrast(hue, COLORWAY_TINT[colorway] * vivid, dark)

  // Re-tinting every window on each pixel of drag is wasteful; settle first.
  const commit = (h: number, v: number) => {
    setHue(h)
    setVivid(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void api.setSpaceColor(space.id, h, v), 40)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  // Pinned under the swatch, kept on screen, following scroll.
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const left = Math.min(window.innerWidth - POP_W - 8, Math.max(8, r.right + 6 - POP_W))
      // Opens upward when there isn't room below the swatch.
      const h = pop.current?.offsetHeight ?? 0
      const above = r.bottom + 10 + h > window.innerHeight - 8 && r.top - 10 - h >= 8
      setPos({ top: above ? r.top - 10 - h : r.bottom + 10, left, above })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchor])

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !anchor.current?.contains(t)) closeRef.current(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [anchor])

  // Drawn once into a module-level cached ImageData canvas using pure-JS OKLCH math.
  useEffect(() => {
    const cv = canvas.current
    const g = cv?.getContext('2d')
    if (!cv || !g) return
    const dpr = window.devicePixelRatio || 1
    cv.width = FIELD_W * dpr
    cv.height = FIELD_H * dpr
    const cached = getCachedColorField()
    if (cached) g.drawImage(cached, 0, 0, cv.width, cv.height)
  }, [])

  const fromPointer = (e: React.PointerEvent) => {
    const r = field.current!.getBoundingClientRect()
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    commit(snapHue(fx * 359), +(SPACE_VIVID_MAX - fy * (SPACE_VIVID_MAX - SPACE_VIVID_MIN)).toFixed(2))
  }
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1
    const clampV = (v: number) => +Math.min(SPACE_VIVID_MAX, Math.max(SPACE_VIVID_MIN, v)).toFixed(2)
    if (e.key === 'ArrowRight') commit((hue + step) % 360, vivid)
    else if (e.key === 'ArrowLeft') commit((hue - step + 360) % 360, vivid)
    else if (e.key === 'ArrowUp') commit(hue, clampV(vivid + step * 0.01))
    else if (e.key === 'ArrowDown') commit(hue, clampV(vivid - step * 0.01))
    else return
    e.preventDefault()
  }
  const pct = Math.round(vivid * 100)

  return (
    <m.div
      ref={pop}
      className="color-pop"
      role="dialog"
      aria-label="Custom color"
      style={{
        top: pos?.top ?? -9999,
        left: pos?.left ?? 0,
        transformOrigin: pos?.above ? 'calc(100% - 18px) calc(100% + 6px)' : undefined
      }}
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12, ease: 'easeOut' } }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        // Esc closes this, not Settings.
        e.stopPropagation()
        onClose(true)
      }}
    >
      <div className="color-pop-head">
        <span className="color-pop-title">Custom color</span>
        <span className="color-pop-value">
          {hue}° · {pct}%
        </span>
      </div>
      <div
        ref={field}
        className="color-field"
        tabIndex={0}
        role="slider"
        aria-label="Hue and vividness"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={hue}
        aria-valuetext={`Hue ${hue} degrees, vividness ${pct} percent`}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e)
        }}
      >
        <canvas ref={canvas} />
        <span
          className="color-field-thumb"
          style={{
            left: `${(hue / 359) * 100}%`,
            top: `${((SPACE_VIVID_MAX - vivid) / (SPACE_VIVID_MAX - SPACE_VIVID_MIN)) * 100}%`,
            background: `oklch(0.72 ${0.12 * vivid} ${hue})`
          }}
        />
      </div>
      <div className="color-field-axes" aria-hidden>
        <span>Hue →</span>
        <span>↑ More vivid</span>
      </div>
      <div className="color-meter">
        <span className="color-meter-sample">
          Aa<small>Sidebar text</small>
        </span>
        <span className="color-meter-badge">
          {contrast.toFixed(1)}:1 · {contrast >= 7 ? 'AAA' : contrast >= 4.5 ? 'AA' : 'Low'}
        </span>
      </div>
      <div className="color-pop-foot">
        <button className="color-pop-link" disabled={vivid === 1} onClick={() => commit(hue, 1)}>
          Reset vividness
        </button>
        <button className="color-pop-link" onClick={() => onClose(true)}>
          Done
        </button>
      </div>
    </m.div>
  )
}

let cachedColorField: HTMLCanvasElement | null = null
function getCachedColorField(): HTMLCanvasElement | null {
  if (cachedColorField) return cachedColorField
  const off = document.createElement('canvas')
  off.width = FIELD_W
  off.height = FIELD_H
  const ctx = off.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(FIELD_W, FIELD_H)
  const d = img.data
  let ptr = 0
  for (let y = 0; y < FIELD_H; y++) {
    const v = SPACE_VIVID_MAX - (y / FIELD_H) * (SPACE_VIVID_MAX - SPACE_VIVID_MIN)
    const c = 0.12 * v
    for (let x = 0; x < FIELD_W; x++) {
      const [r, g, b] = oklchToSrgb(0.72, c, (x / FIELD_W) * 359)
      d[ptr++] = Math.round(r * 255)
      d[ptr++] = Math.round(g * 255)
      d[ptr++] = Math.round(b * 255)
      d[ptr++] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  cachedColorField = off
  return off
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
      <Reveal show={adding} gap={12}>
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
      </Reveal>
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

const PERMISSION_KIND_LABELS: Record<SitePermissionKind, string> = {
  camera: 'Camera',
  microphone: 'Microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  clipboard: 'Clipboard'
}

function normalizeHostClient(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  let host = trimmed
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    host = new URL(withScheme).hostname.toLowerCase()
  } catch {
    host = trimmed.replace(/^https?:\/\//, '').split(/[/?#:]/)[0] ?? ''
  }
  host = host.replace(/^www\./, '').replace(/^\.+|\.+$/g, '')
  if (!host || /\s/.test(host) || (!host.includes('.') && host !== 'localhost')) return ''
  return host
}

function displayOrigin(origin: string): string {
  try {
    const u = new URL(origin)
    return u.host
  } catch {
    return origin
  }
}

function countActiveFilterLines(text: string): number {
  let n = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('!') || line.startsWith('[Adblock')) continue
    n++
  }
  return n
}

function PrivacySection({
  s,
  spaces,
  activeSpaceId,
  stats,
  customFilters,
  onCustomFiltersChange,
  onSaveCustomFilters,
  onUpdate,
  onSettingsReplaced,
  onRefreshStats
}: {
  s: Settings
  spaces: Space[]
  activeSpaceId: string | null
  stats: PrivacyStats | null
  customFilters: string
  onCustomFiltersChange: (value: string) => void
  onSaveCustomFilters: () => Promise<void>
  onUpdate: (patch: Partial<Settings>) => Promise<Settings>
  onSettingsReplaced: (next: Settings) => void
  onRefreshStats: () => Promise<void>
}) {
  const [clearScope, setClearScope] = useState<ClearDataScope>('active')
  const [exportOpen, setExportOpen] = useState(false)

  const activeSpace = spaces.find((sp) => sp.id === activeSpaceId) ?? spaces[0]
  const hasMultipleProfiles = spaces.length > 1
  const scopeLabel =
    clearScope === 'all' ? 'all profiles' : activeSpace ? `“${activeSpace.name}”` : 'this profile'

  const blockedBadge =
    s.adBlock && stats && stats.blockedRequests > 0
      ? `${stats.blockedRequests.toLocaleString()} blocked`
      : undefined
  const strippedBadge =
    s.stripTrackingParams && stats && stats.strippedLinks > 0
      ? `${stats.strippedLinks.toLocaleString()} cleaned`
      : undefined
  const httpsBadge =
    s.httpsFirst && stats && stats.upgradedHttps > 0
      ? `${stats.upgradedHttps.toLocaleString()} upgraded`
      : undefined

  return (
    <>
      <Group
        title="Blocking"
        keywords="adblock ads trackers ghostery allowlist exceptions off filters ublock adblock plus custom rules"
      >
        <Row
          label="Block ads and trackers"
          badge={blockedBadge}
          hint="Stop ads and tracking scripts."
          info="Stops tracking scripts and ads across sites, powered by Ghostery."
        >
          <Toggle
            checked={s.adBlock}
            onChange={async (v) => {
              await onUpdate({ adBlock: v })
              await onRefreshStats()
            }}
          />
        </Row>
        <Reveal show={s.adBlock} gap={2} className="settings-reveal-rows">
            <AllowlistRow
              sites={s.adBlockAllowlist}
              onChange={(adBlockAllowlist) => void onUpdate({ adBlockAllowlist })}
            />
            <CustomFiltersRow
              enabled={s.adBlockCustomFiltersEnabled}
              value={customFilters}
              onToggle={async (v) => {
                await onUpdate({ adBlockCustomFiltersEnabled: v })
                await onRefreshStats()
              }}
              onChange={onCustomFiltersChange}
              onCommit={onSaveCustomFilters}
            />
        </Reveal>
      </Group>

      <Group
        title="Tracking & links"
        keywords="third party cookies cross-site trackers follow click links utm fbclid gclid gpc dnt sell share data referrer https secure"
      >
        <Row
          label="Stop trackers following you between sites"
          hint="Block cookies from other sites."
          info="Blocks third-party cookies across sites. Off by default, as in Chrome, to avoid breaking embedded sign-ins."
        >
          <Toggle
            checked={s.blockThirdPartyCookies}
            onChange={(v) => void onUpdate({ blockThirdPartyCookies: v })}
          />
        </Row>
        <Row
          label="Remove click trackers from links"
          badge={strippedBadge}
          hint="Remove tracking codes from links."
          info="Takes tracking codes (gclid, fbclid, utm_*) out of links you open and copy."
        >
          <Toggle
            checked={s.stripTrackingParams}
            onChange={(v) => void onUpdate({ stripTrackingParams: v })}
          />
        </Row>
        <Row
          label="Tell sites not to sell or share your data"
          hint="Ask sites not to track you."
          info="Sends the Global Privacy Control (Sec-GPC) and Do Not Track signals to websites."
        >
          <Toggle
            checked={s.globalPrivacyControl}
            onChange={(v) => void onUpdate({ globalPrivacyControl: v })}
          />
        </Row>
        <Row
          label="Trim cross-site referrers"
          hint="Share only the domain with other sites."
          info="Shares only the site’s domain—not the full page address—when you follow a link to another site."
        >
          <Toggle checked={s.trimReferrer} onChange={(v) => void onUpdate({ trimReferrer: v })} />
        </Row>
        <Row
          label="Try HTTPS first"
          badge={httpsBadge}
          hint="Use the secure version of sites."
          info="Loads the encrypted HTTPS version of a page when available, falling back automatically if a site doesn’t support it."
        >
          <Toggle checked={s.httpsFirst} onChange={(v) => void onUpdate({ httpsFirst: v })} />
        </Row>
      </Group>

      <Group
        title="Site permissions"
        keywords="notifications camera microphone mic location geolocation clipboard allow block forget choices"
      >
        <Row
          label="Let sites ask to send notifications"
          hint="Let sites ask to send notifications."
          info="Only a site you allow can send notifications. Turn off to decline all requests silently."
        >
          <Toggle
            checked={s.allowNotifications}
            onChange={(v) => void onUpdate({ allowNotifications: v })}
          />
        </Row>
        <SitePermissionsRow
          permissions={s.sitePermissions}
          onToggle={async (origin, kind, current) => {
            const next = await api.setSitePermission(origin, kind, current === 'allow' ? 'deny' : 'allow')
            onSettingsReplaced(next)
          }}
          onForgetSite={async (origin) => {
            const next = await api.forgetSitePermissions(origin)
            onSettingsReplaced(next)
          }}
          onForgetAll={async () => {
            const next = await api.forgetSitePermissions()
            onSettingsReplaced(next)
          }}
        />
      </Group>

      <Group
        title="Browsing data"
        keywords="clear history trails export html json cookies sign out cache storage quit profile"
      >
        {hasMultipleProfiles && (
          <Row
            label="Clear data for"
            hint={
              clearScope === 'active' && activeSpace
                ? `Applies to “${activeSpace.name}”${activeSpace.isolated ? ' (isolated cookies)' : ''}.`
                : 'Applies to every profile in Cooper.'
            }
          >
            <div className="settings-segmented" role="radiogroup" aria-label="Clear data scope">
              {(
                [
                  { id: 'active', label: 'This profile' },
                  { id: 'all', label: 'All profiles' }
                ] as { id: ClearDataScope; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  role="radio"
                  aria-checked={clearScope === opt.id}
                  className="settings-seg-btn"
                  onClick={() => setClearScope(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Row>
        )}
        <Row label="History & trails" hint="Every page saved across your trails.">
          <div className="settings-inline">
            {exportOpen ? (
              <>
                <button
                  className="settings-btn"
                  onClick={async () => {
                    setExportOpen(false)
                    await api.exportHistory('html')
                  }}
                >
                  HTML
                </button>
                <button
                  className="settings-btn"
                  onClick={async () => {
                    setExportOpen(false)
                    await api.exportHistory('json')
                  }}
                >
                  JSON
                </button>
                <button
                  className="icon-btn"
                  aria-label="Cancel export"
                  onClick={() => setExportOpen(false)}
                >
                  <IconX size={13} stroke={2} aria-hidden />
                </button>
              </>
            ) : (
              <button className="settings-btn" onClick={() => setExportOpen(true)}>
                Export…
              </button>
            )}
            <button className="settings-btn" onClick={() => void api.clearHistory(clearScope)}>
              Clear…
            </button>
          </div>
        </Row>
        <Row
          label="Cookies and site data"
          hint={`Signs you out of every site in ${scopeLabel}.`}
        >
          <button
            className="settings-btn"
            onClick={() => void api.clearBrowsingData('site-data', clearScope)}
          >
            Sign out of everything
          </button>
        </Row>
        <Row label="Cache" hint="Only the saved copies of pages’ images and files.">
          <button
            className="settings-btn"
            onClick={() => void api.clearBrowsingData('cache', clearScope)}
          >
            Clear
          </button>
        </Row>
        <Row
          label="Clear automatically on quit"
          hint="Clear temporary data when Cooper closes."
          info="Tidies up temporary browsing data whenever Cooper closes."
        >
          <select
            value={s.clearOnQuit}
            onChange={(e) => void onUpdate({ clearOnQuit: e.target.value as ClearOnQuitMode })}
          >
            <option value="off">Off</option>
            <option value="cache">Cache only</option>
            <option value="cookies-and-cache">Cookies and cache</option>
          </select>
        </Row>
      </Group>

      <Group
        title="Network & proxy"
        keywords="proxy socks5 http https pac network vpn webrtc ip leak local"
      >
        <ProxyRow
          proxy={s.proxy}
          onApply={async (proxy) => {
            await onUpdate({ proxy })
          }}
        />
        <Row
          label="Protect local IP from WebRTC"
          hint="Hide your IP address from WebRTC."
          info="Stops websites from discovering your local or non-VPN IP address through WebRTC."
        >
          <Toggle
            checked={s.webrtcIpProtection}
            onChange={(v) => void onUpdate({ webrtcIpProtection: v })}
          />
        </Row>
      </Group>
    </>
  )
}

/** Nested row under AdBlock: per-site allowlist with inline add + removable chips. */
function AllowlistRow({
  sites,
  onChange
}: {
  sites: string[]
  onChange: (next: string[]) => void
}) {
  const [input, setInput] = useState('')
  const m = useMatch(
    "Sites it's off for",
    'Includes subdomains. Open pages change when reloaded.',
    'allowlist whitelist exceptions pause domain',
    sites.join(' ')
  )
  if (!m.show) return null

  const normalized = normalizeHostClient(input)
  const add = () => {
    if (!normalized) return
    if (!sites.includes(normalized)) onChange([...sites, normalized])
    setInput('')
  }

  return (
    <div className="settings-row settings-row-visual settings-row-sub">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Sites it’s off for</span>
          <span className="settings-row-hint">Includes subdomains. Open pages change when reloaded.</span>
        </div>
        <div className="privacy-add-inline">
          <input
            className="shortcut-input privacy-domain-input"
            value={input}
            placeholder="example.com"
            spellCheck={false}
            aria-label="Site to allow ads on"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
          />
          <button className="settings-btn" disabled={!normalized} onClick={add}>
            Add
          </button>
        </div>
      </div>
      {sites.length > 0 && (
        <div className="privacy-chips">
          {sites.map((host) => (
            <span key={host} className="privacy-chip">
              <span>{host}</span>
              <button
                className="privacy-chip-remove"
                aria-label={`Remove ${host} from allowlist`}
                onClick={() => onChange(sites.filter((x) => x !== host))}
              >
                <IconX size={11} stroke={2} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Nested row under AdBlock: custom uBO / ABP filter rules toggle + editor. */
function CustomFiltersRow({
  enabled,
  value,
  onToggle,
  onChange,
  onCommit
}: {
  enabled: boolean
  value: string
  onToggle: (v: boolean) => Promise<void>
  onChange: (v: string) => void
  onCommit: () => Promise<void>
}) {
  const m = useMatch(
    'Use my own filters',
    'Add rules and filter lists in uBlock Origin or Adblock Plus syntax.',
    'custom rules cosmetic network'
  )
  if (!m.show) return null
  const ruleCount = countActiveFilterLines(value)

  return (
    <div className="settings-row settings-row-visual settings-row-sub">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">
            Use my own filters
            {enabled && ruleCount > 0 && (
              <span className="settings-badge">
                {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
              </span>
            )}
          </span>
          <span className="settings-row-hint">
            Add rules in uBlock Origin or Adblock Plus syntax, one per line.
          </span>
        </div>
        <Toggle checked={enabled} onChange={(v) => void onToggle(v)} />
      </div>
      <Reveal show={enabled} gap={12}>
        <textarea
          className="privacy-filters-box"
          rows={4}
          value={value}
          spellCheck={false}
          placeholder={'! Block a tracker or hide an element\n||ads.example.com^\nexample.com##.promo-banner'}
          aria-label="Custom filter rules"
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => void onCommit()}
        />
      </Reveal>
    </div>
  )
}

/** Saved per-site permissions with granular Allow/Block toggle and Forget all. */
function SitePermissionsRow({
  permissions,
  onToggle,
  onForgetSite,
  onForgetAll
}: {
  permissions: Settings['sitePermissions']
  onToggle: (origin: string, kind: SitePermissionKind, current: 'allow' | 'deny') => Promise<void>
  onForgetSite: (origin: string) => Promise<void>
  onForgetAll: () => Promise<void>
}) {
  const origins = Object.keys(permissions).sort()
  const m = useMatch(
    'Camera, microphone, location and notifications',
    'What each site was allowed or refused',
    'permissions forget choices reset',
    origins.join(' ')
  )
  if (!m.show) return null

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Camera, microphone, location and notifications</span>
          <span className="settings-row-hint">
            {origins.length === 0
              ? 'What each site was allowed or refused. Cooper asks before granting access.'
              : `${origins.length} ${origins.length === 1 ? 'site' : 'sites'} remembered. Click a permission to switch Allow or Block.`}
          </span>
        </div>
        <button
          className="settings-btn"
          disabled={origins.length === 0}
          onClick={() => void onForgetAll()}
        >
          Forget choices
        </button>
      </div>
      {origins.length > 0 && (
        <div className="privacy-perms-list">
          {origins.map((origin) => {
            const entries = Object.entries(permissions[origin] ?? {}) as [
              SitePermissionKind,
              'allow' | 'deny'
            ][]
            return (
              <div key={origin} className="privacy-perm-site">
                <span className="privacy-perm-origin">{displayOrigin(origin)}</span>
                <div className="privacy-perm-pills">
                  {entries.map(([kind, decision]) => (
                    <button
                      key={kind}
                      className="privacy-perm-pill"
                      data-decision={decision}
                      title={`Click to ${decision === 'allow' ? 'block' : 'allow'} ${PERMISSION_KIND_LABELS[kind].toLowerCase()}`}
                      onClick={() => void onToggle(origin, kind, decision)}
                    >
                      {PERMISSION_KIND_LABELS[kind]} · {decision === 'allow' ? 'Allowed' : 'Blocked'}
                    </button>
                  ))}
                </div>
                <button
                  className="icon-btn"
                  aria-label={`Forget permissions for ${displayOrigin(origin)}`}
                  onClick={() => void onForgetSite(origin)}
                >
                  <IconX size={12} stroke={2} aria-hidden />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Proxy mode selector with inline Manual / PAC fields and Apply button. */
function ProxyRow({
  proxy,
  onApply
}: {
  proxy: ProxySettings
  onApply: (next: ProxySettings) => Promise<void>
}) {
  const [draft, setDraft] = useState<ProxySettings>(proxy)
  const [justApplied, setJustApplied] = useState(false)
  const appliedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setDraft(proxy)
  }, [proxy])

  useEffect(() => {
    return () => {
      if (appliedTimer.current) clearTimeout(appliedTimer.current)
    }
  }, [])

  const m = useMatch(
    'Send everything through a proxy',
    'Mac network settings direct manual socks5 http https pac auto-config'
  )
  if (!m.show) return null

  const dirty =
    draft.mode !== proxy.mode ||
    draft.protocol !== proxy.protocol ||
    draft.host.trim() !== proxy.host.trim() ||
    draft.port.trim() !== proxy.port.trim() ||
    draft.bypass !== proxy.bypass ||
    draft.pacUrl.trim() !== proxy.pacUrl.trim()

  const canApply =
    draft.mode === 'system' ||
    draft.mode === 'direct' ||
    (draft.mode === 'manual' && draft.host.trim().length > 0) ||
    (draft.mode === 'pac' && draft.pacUrl.trim().length > 0)

  const commit = async (next: ProxySettings) => {
    await onApply(next)
    setJustApplied(true)
    if (appliedTimer.current) clearTimeout(appliedTimer.current)
    appliedTimer.current = setTimeout(() => {
      appliedTimer.current = null
      setJustApplied(false)
    }, 1800)
  }

  const hint =
    draft.mode === 'system'
      ? `Off: Cooper follows ${isMac() ? 'your Mac’s' : `${systemName()}’s`} own network settings.`
      : draft.mode === 'direct'
        ? 'Direct: connects without using any system proxy.'
        : draft.mode === 'manual'
          ? 'Routes all browsing traffic through the proxy server below.'
          : 'Uses a Proxy Auto-Config (PAC) script URL to choose routes.'

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Send everything through a proxy</span>
          <span className="settings-row-hint">{hint}</span>
        </div>
        <select
          value={draft.mode}
          onChange={(e) => {
            const mode = e.target.value as ProxyMode
            const next = { ...draft, mode }
            setDraft(next)
            if (mode === 'system' || mode === 'direct') void commit(next)
          }}
        >
          <option value="system">Off, or {isMac() ? 'the Mac’s' : `${systemName()}’s`} own</option>
          <option value="direct">Direct (no proxy)</option>
          <option value="manual">Manual proxy…</option>
          <option value="pac">Auto-config URL (PAC)…</option>
        </select>
      </div>

      <Reveal show={draft.mode === 'manual'} gap={12}>
        <div className="privacy-proxy-panel">
          <div className="privacy-proxy-grid">
            <select
              className="privacy-proxy-proto"
              aria-label="Proxy protocol"
              value={draft.protocol}
              onChange={(e) => setDraft({ ...draft, protocol: e.target.value as ProxyProtocol })}
            >
              <option value="http">HTTP</option>
              <option value="https">HTTPS</option>
              <option value="socks5">SOCKS5</option>
            </select>
            <input
              className="shortcut-input privacy-proxy-host"
              value={draft.host}
              placeholder="Host (e.g. 127.0.0.1)"
              spellCheck={false}
              aria-label="Proxy host"
              onChange={(e) => setDraft({ ...draft, host: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && canApply && void commit(draft)}
            />
            <input
              className="shortcut-input privacy-proxy-port"
              value={draft.port}
              placeholder="Port"
              spellCheck={false}
              aria-label="Proxy port"
              onChange={(e) => setDraft({ ...draft, port: e.target.value.replace(/[^\d]/g, '') })}
              onKeyDown={(e) => e.key === 'Enter' && canApply && void commit(draft)}
            />
          </div>
          <div className="privacy-proxy-foot">
            <input
              className="shortcut-input privacy-proxy-bypass"
              value={draft.bypass}
              placeholder="Bypass for (localhost, 127.0.0.1)"
              spellCheck={false}
              aria-label="Proxy bypass hosts"
              onChange={(e) => setDraft({ ...draft, bypass: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && canApply && void commit(draft)}
            />
            <button
              className="settings-btn settings-btn-primary"
              disabled={!canApply || !dirty}
              onClick={() => void commit(draft)}
            >
              {justApplied ? 'Applied' : 'Apply'}
            </button>
          </div>
        </div>
      </Reveal>

      <Reveal show={draft.mode === 'pac'} gap={12}>
        <div className="privacy-proxy-foot">
          <input
            className="shortcut-input privacy-proxy-bypass"
            value={draft.pacUrl}
            placeholder="https://example.com/proxy.pac"
            spellCheck={false}
            aria-label="PAC script URL"
            onChange={(e) => setDraft({ ...draft, pacUrl: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && canApply && void commit(draft)}
          />
          <button
            className="settings-btn settings-btn-primary"
            disabled={!canApply || !dirty}
            onClick={() => void commit(draft)}
          >
            {justApplied ? 'Applied' : 'Apply'}
          </button>
        </div>
      </Reveal>
    </div>
  )
}

/** Stacked row: label + hint on top, visual thumbnails underneath. */
function VisualRow({
  label,
  hint,
  info,
  children
}: {
  label: string
  hint?: string
  info?: string
  children: React.ReactNode
}) {
  if (!useMatch(label, hint, info).show) return null
  return (
    <div className="settings-row settings-row-visual">
      <div className="settings-row-text">
        <span className="settings-row-label">
          {label}
          {info && <InfoTip text={info} label={label} />}
        </span>
        {hint && <span className="settings-row-hint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

const PASSWORD_EXTENSION_PATTERN =
  /bitwarden|1password|proton\s*pass|dashlane|lastpass|keeper|roboform|icloud\s*passwords|nordpass|enpass|keepass/i

const RECOMMENDED_PASSWORD_EXTENSIONS = [
  {
    id: 'ghmbeldphafepmbegfdlkpapadhbakde',
    name: 'Proton Pass',
    detail: 'End-to-end encrypted logins, 2FA, and Hide-My-Email aliases',
    url: 'https://chromewebstore.google.com/detail/proton-pass-free-password/ghmbeldphafepmbegfdlkpapadhbakde'
  },
  {
    id: 'nngceckbapebfimnlniiiahkandclblb',
    name: 'Bitwarden',
    detail: 'Open-source cross-platform password manager and passkeys',
    url: 'https://chromewebstore.google.com/detail/bitwarden-password-manage/nngceckbapebfimnlniiiahkandclblb'
  },
  {
    id: 'fdjamakpfbbddfjaooikfcpapjohcfmg',
    name: 'Dashlane',
    detail: 'Password autofill, generator, and breach alerts',
    url: 'https://chromewebstore.google.com/detail/dashlane-password-manager/fdjamakpfbbddfjaooikfcpapjohcfmg'
  }
] as const

function PasswordsSection({
  s,
  status,
  extensions,
  onUpdate,
  onRefreshStatus,
  onOpenExtensions
}: {
  s: Settings
  status: PasswordVaultStatus | null
  extensions: ExtensionInfo[]
  onUpdate: (patch: Partial<Settings>) => Promise<Settings>
  onRefreshStatus: () => Promise<void>
  onOpenExtensions: () => void
}) {
  const activeExtensions = extensions.filter((x) => !x.error)
  const passwordExtensions = activeExtensions.filter((x) => PASSWORD_EXTENSION_PATTERN.test(x.name))
  const installedIds = new Set(activeExtensions.map((x) => x.id))
  const touchIdAvailable = status?.touchIdAvailable ?? false
  const usingExtension = s.passwordManager === 'extension'

  return (
    <>
      <Group
        title="Password manager"
        keywords="manage passwords with cooper extension proton pass bitwarden dashlane chrome web store"
        hint={
          usingExtension
            ? 'Extensions that require a desktop app bridge (like 1Password or iCloud Passwords) aren’t supported in Cooper.'
            : undefined
        }
      >
        <Row
          label="Manage passwords with"
          info={
            usingExtension
              ? 'Cooper’s built-in save and autofill popups are paused so your extension handles sign-ins cleanly.'
              : `Cooper saves and fills passwords using ${keychainName()}, and offers to save new ones as you sign in.`
          }
          hint={
            usingExtension
              ? 'Cooper’s own popups are paused.'
              : `Saved in ${keychainName()}.`
          }
        >
          <div className="settings-segmented" role="radiogroup" aria-label="Manage passwords with">
            {(
              [
                { id: 'cooper', label: 'Cooper' },
                { id: 'extension', label: 'Extension' }
              ] as { id: PasswordManagerMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                role="radio"
                aria-checked={s.passwordManager === opt.id}
                className="settings-seg-btn"
                onClick={() => void onUpdate({ passwordManager: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </Row>

        {usingExtension && (
          <>
            {passwordExtensions.length > 0 ? (
              <Row
                label={passwordExtensions.map((x) => x.name).join(', ')}
                badge="Connected"
                hint="Your extension handles sign-ins."
                info="Your extension’s own autofill and save prompts will appear on sign-in pages."
              >
                <button className="settings-btn" onClick={onOpenExtensions}>
                  Manage
                </button>
              </Row>
            ) : (
              <Row
                label="No password manager extension installed"
                hint="Install one below, then sign in."
                info="Install one below from the Chrome Web Store, then sign in from its toolbar icon."
                muted
              >
                <button className="settings-btn" onClick={() => void api.openWebStore()}>
                  Web Store…
                </button>
              </Row>
            )}
            <RecommendedExtensionsRow installedIds={installedIds} />
          </>
        )}

        {!usingExtension && passwordExtensions.length > 0 && (
          <Row
            label="Extension detected"
            detail={passwordExtensions.map((x) => x.name).join(', ')}
            hint="Switch to Extension above to pause popups."
            info="Switch to Extension above to pause Cooper’s popups so they don’t overlap."
          >
            <button
              className="settings-btn"
              onClick={() => void onUpdate({ passwordManager: 'extension' })}
            >
              Use extension
            </button>
          </Row>
        )}
      </Group>

      <Group
        title="Your passwords"
        keywords="vault keychain touch id save autofill sign-in passkeys webauthn never asked import export csv generate"
      >
        <PasswordVaultRow
          status={status}
          paused={usingExtension}
          onRefreshStatus={onRefreshStatus}
        />
        <Reveal show={!usingExtension} gap={2} className="settings-reveal-rows">
            <Row
              label="Offer to save passwords"
              hint="Asked once per site."
              info="Asked once per site, never again for a site you refuse."
            >
              <Toggle
                checked={s.offerSavePasswords}
                onChange={(v) => void onUpdate({ offerSavePasswords: v })}
              />
            </Row>
            <Row
              label="Fill in sign-ins"
              hint="Saved accounts appear under sign-in boxes."
              info="Click a sign-in box and your saved accounts for the site appear below it."
            >
              <Toggle
                checked={s.autofillPasswords}
                onChange={(v) => void onUpdate({ autofillPasswords: v })}
              />
            </Row>
            {isMac() && (
              <Row
                label="Ask for Touch ID before filling"
                info="Requires Touch ID before a saved password goes into a page."
                hint={
                  touchIdAvailable
                    ? 'Touch ID before a password is filled.'
                    : 'Touch ID isn’t available on this Mac.'
                }
              >
                <Toggle
                  checked={touchIdAvailable && s.requireTouchIdToFill}
                  disabled={!touchIdAvailable}
                  onChange={(v) => void onUpdate({ requireTouchIdToFill: v })}
                />
              </Row>
            )}
            <Row
              label="Clear copied passwords automatically"
              hint="Clear the clipboard after 30 seconds."
              info="Erases a password from your clipboard 30 seconds after you copy it."
            >
              <Toggle
                checked={s.autoClearCopiedPassword}
                onChange={(v) => void onUpdate({ autoClearCopiedPassword: v })}
              />
            </Row>
        </Reveal>
        <Row
          label="Offer passkeys"
          hint={`${isMac() ? 'Touch ID' : isWin() ? 'Windows Hello' : 'Biometrics'} or security keys on supported sites.`}
          info={`Sign in with ${isMac() ? 'Touch ID' : isWin() ? 'Windows Hello' : 'biometric'} or security keys on sites that support passkeys.`}
        >
          <Toggle checked={s.allowPasskeys} onChange={(v) => void onUpdate({ allowPasskeys: v })} />
        </Row>
        <Reveal show={!usingExtension} gap={2}>
          <NeverAskedRow
            sites={s.passwordNeverSaveHosts}
            onChange={(passwordNeverSaveHosts) => void onUpdate({ passwordNeverSaveHosts })}
          />
        </Reveal>
        {status?.applePasswordsAvailable && (
          <Row
            label="Apple Passwords"
            hint="Open Apple’s Passwords app."
            info="Apple’s Passwords app is private to Safari, but you can open it directly from here."
          >
            <button className="settings-btn" onClick={() => void api.openApplePasswords()}>
              Open…
            </button>
          </Row>
        )}
      </Group>

      <Group
        title="Filling in forms"
        keywords="contact details autofill name email phone address street city postal country"
      >
        <ContactDetailsRow
          enabled={s.autofillContactDetails}
          profile={s.contactProfile}
          onToggle={(v) => void onUpdate({ autofillContactDetails: v })}
          onChange={(contactProfile) => void onUpdate({ contactProfile })}
        />
      </Group>
    </>
  )
}

/** Quick 1-click Chrome Web Store installers for popular cloud password manager extensions. */
function RecommendedExtensionsRow({ installedIds }: { installedIds: ReadonlySet<string> }) {
  const m = useMatch(
    'Recommended extensions',
    'Proton Pass Bitwarden Dashlane install chrome web store password manager'
  )
  if (!m.show) return null
  return (
    <div className="settings-row settings-row-visual settings-row-sub">
      <div className="pw-ext-list">
        {RECOMMENDED_PASSWORD_EXTENSIONS.map((ext) => {
          const installed = installedIds.has(ext.id)
          return (
            <div key={ext.id} className="pw-ext-item">
              <div className="settings-row-text">
                <span className="pw-ext-name">{ext.name}</span>
                <span className="settings-row-hint">{ext.detail}</span>
              </div>
              {installed ? (
                <span className="settings-badge">Installed</span>
              ) : (
                <button className="settings-btn" onClick={() => void api.openWebStore(ext.url)}>
                  Install…
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Built-in encrypted password vault drawer inside Passwords settings. */
function PasswordVaultRow({
  status,
  paused,
  onRefreshStatus
}: {
  status: PasswordVaultStatus | null
  paused?: boolean
  onRefreshStatus: () => Promise<void>
}) {
  const [unlocked, setUnlocked] = useState(false)
  const [entries, setEntries] = useState<SavedPasswordSummary[]>([])
  const [filter, setFilter] = useState('')
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<{
    id?: string
    url: string
    username: string
    password: string
    notes: string
    showPassword: boolean
  } | null>(null)

  const m = useMatch(
    'Your passwords',
    'Kept encrypted on your Mac Keychain Touch ID vault open import export csv add'
  )
  if (!m.show) return null

  const count = unlocked ? entries.length : (status?.count ?? 0)
  const touchId = status?.touchIdAvailable ?? false

  const openVault = async () => {
    const list = await api.unlockPasswords()
    if (!list) return
    setEntries(list)
    setUnlocked(true)
    await onRefreshStatus()
  }

  const lockVault = async () => {
    await api.lockPasswords()
    setUnlocked(false)
    setEntries([])
    setRevealed({})
    setEditing(null)
    setFilter('')
  }

  const toggleReveal = async (id: string) => {
    if (id in revealed) {
      const next = { ...revealed }
      delete next[id]
      setRevealed(next)
      return
    }
    const pw = await api.revealPassword(id)
    if (pw !== null) setRevealed((r) => ({ ...r, [id]: pw }))
  }

  const startEdit = async (entry: SavedPasswordSummary) => {
    const pw = revealed[entry.id] ?? (await api.revealPassword(entry.id)) ?? ''
    setEditing({
      id: entry.id,
      url: entry.origin,
      username: entry.username,
      password: pw,
      notes: entry.notes,
      showPassword: false
    })
  }

  const saveEdit = async () => {
    if (!editing || !editing.url.trim() || !editing.password) return
    const next = await api.savePassword({
      id: editing.id,
      url: editing.url,
      username: editing.username,
      password: editing.password,
      notes: editing.notes
    })
    setEntries(next)
    setEditing(null)
    setRevealed({})
    await onRefreshStatus()
  }

  const filtered = entries.filter((e) => {
    const q = filter.trim().toLowerCase()
    if (!q) return true
    return e.host.toLowerCase().includes(q) || e.username.toLowerCase().includes(q) || e.notes.toLowerCase().includes(q)
  })

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">
            Your passwords
            {count > 0 && <span className="settings-badge">{count} saved</span>}
          </span>
          <span className="settings-row-hint">
            {paused
              ? 'Autofill is paused while using an extension. Open anytime to view or export your saved logins.'
              : touchId
                ? 'Kept safe in your Mac’s Keychain, shown with Touch ID.'
                : `Kept encrypted on this ${deviceNoun()} with ${keychainName()}.`}
          </span>
        </div>
        {unlocked ? (
          <button className="settings-btn" onClick={() => void lockVault()}>
            Lock
          </button>
        ) : (
          <button className="settings-btn" onClick={() => void openVault()}>
            Open…
          </button>
        )}
      </div>

      <Reveal show={unlocked} gap={12}>
        <div className="pw-vault-panel">
          <div className="pw-vault-bar">
            <input
              className="shortcut-input pw-vault-search"
              value={filter}
              placeholder="Filter sites or usernames…"
              spellCheck={false}
              aria-label="Filter saved passwords"
              onChange={(e) => setFilter(e.target.value)}
            />
            <button
              className="settings-btn"
              onClick={() =>
                setEditing({ url: '', username: '', password: '', notes: '', showPassword: true })
              }
            >
              Add
            </button>
            <button
              className="settings-btn"
              onClick={async () => {
                const res = await api.importPasswordsCsv()
                if (res && res.imported > 0) {
                  const list = await api.unlockPasswords()
                  if (list) setEntries(list)
                  await onRefreshStatus()
                }
              }}
            >
              Import…
            </button>
            <button
              className="settings-btn"
              disabled={entries.length === 0}
              onClick={() => void api.exportPasswordsCsv()}
            >
              Export…
            </button>
          </div>

          <Reveal show={!!editing} gap={8}>
            {editing && (
              <div className="pw-editor">
                <div className="pw-editor-grid">
                  <input
                    className="shortcut-input"
                    value={editing.url}
                    placeholder="Website (example.com)"
                    spellCheck={false}
                    aria-label="Website"
                    onChange={(e) => setEditing({ ...editing, url: e.target.value })}
                  />
                  <input
                    className="shortcut-input"
                    value={editing.username}
                    placeholder="Username or email"
                    spellCheck={false}
                    aria-label="Username or email"
                    onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                  />
                </div>
                <div className="pw-editor-pass-row">
                  <input
                    className="shortcut-input"
                    type={editing.showPassword ? 'text' : 'password'}
                    value={editing.password}
                    placeholder="Password"
                    spellCheck={false}
                    aria-label="Password"
                    onChange={(e) => setEditing({ ...editing, password: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
                  />
                  <button
                    className="icon-btn"
                    title={editing.showPassword ? 'Hide password' : 'Show password'}
                    aria-label={editing.showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setEditing({ ...editing, showPassword: !editing.showPassword })}
                  >
                    {editing.showPassword ? <IconEyeOff size={14} stroke={1.75} /> : <IconEye size={14} stroke={1.75} />}
                  </button>
                  <button
                    className="settings-btn settings-btn-icon"
                    title="Generate a strong 20-character password"
                    onClick={async () => {
                      const pw = await api.generatePassword(20)
                      setEditing((cur) => (cur ? { ...cur, password: pw, showPassword: true } : cur))
                    }}
                  >
                    <IconRefresh size={12} stroke={2} aria-hidden />
                    Generate
                  </button>
                </div>
                <div className="pw-editor-foot">
                  <input
                    className="shortcut-input pw-editor-notes"
                    value={editing.notes}
                    placeholder="Notes (optional)"
                    aria-label="Notes"
                    onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && void saveEdit()}
                  />
                  <div className="settings-inline">
                    <button className="settings-btn" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                    <button
                      className="settings-btn settings-btn-primary"
                      disabled={!editing.url.trim() || !editing.password}
                      onClick={() => void saveEdit()}
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            )}
          </Reveal>

          {filtered.length === 0 ? (
            <p className="pw-empty">
              {entries.length === 0
                ? 'No saved passwords yet. Sign in to a website, click Add, or import a CSV.'
                : `No saved passwords match “${filter.trim()}”.`}
            </p>
          ) : (
            <div className="pw-list">
              {filtered.map((item) => {
                const shown = revealed[item.id]
                return (
                  <div key={item.id} className="pw-item">
                    <div className="pw-item-info">
                      <span className="pw-item-host">
                        {item.host}
                        {item.weak && <span className="pw-health">Weak</span>}
                        {item.reused && <span className="pw-health">Reused</span>}
                      </span>
                      <span className="pw-item-user">{item.username || 'No username'}</span>
                      {shown !== undefined && <span className="pw-item-secret">{shown}</span>}
                    </div>
                    <div className="pw-item-actions">
                      <button
                        className="icon-btn"
                        title={shown !== undefined ? 'Hide password' : 'Show password'}
                        aria-label={`Reveal password for ${item.host}`}
                        onClick={() => void toggleReveal(item.id)}
                      >
                        {shown !== undefined ? (
                          <IconEyeOff size={13} stroke={1.75} aria-hidden />
                        ) : (
                          <IconEye size={13} stroke={1.75} aria-hidden />
                        )}
                      </button>
                      <button
                        className="icon-btn"
                        title="Copy password"
                        aria-label={`Copy password for ${item.host}`}
                        onClick={() => void api.copyPassword(item.id)}
                      >
                        <IconCopy size={13} stroke={1.75} aria-hidden />
                      </button>
                      <button className="settings-btn profile-space-ungroup" onClick={() => void startEdit(item)}>
                        Edit
                      </button>
                      <button
                        className="icon-btn"
                        title="Delete saved password"
                        aria-label={`Delete password for ${item.host}`}
                        onClick={async () => {
                          const next = await api.deletePassword(item.id)
                          setEntries(next)
                          await onRefreshStatus()
                        }}
                      >
                        <IconTrashFilled size={13} aria-hidden />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Reveal>
    </div>
  )
}

/** Sites told never to offer saving passwords, with Forget all + individual removal. */
function NeverAskedRow({
  sites,
  onChange
}: {
  sites: string[]
  onChange: (next: string[]) => void
}) {
  const m = useMatch('Sites never asked', 'told to stop offering forget excluded passwords', sites.join(' '))
  if (!m.show) return null

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Sites never asked</span>
          <span className="settings-row-hint">
            {sites.length === 0
              ? 'No sites told to stop offering.'
              : `${sites.length} ${sites.length === 1 ? 'site' : 'sites'} told to stop offering.`}
          </span>
        </div>
        <button className="settings-btn" disabled={sites.length === 0} onClick={() => onChange([])}>
          Forget
        </button>
      </div>
      {sites.length > 0 && (
        <div className="privacy-chips">
          {sites.map((host) => (
            <span key={host} className="privacy-chip">
              <span>{host}</span>
              <button
                className="privacy-chip-remove"
                aria-label={`Allow saving passwords on ${host} again`}
                onClick={() => onChange(sites.filter((x) => x !== host))}
              >
                <IconX size={11} stroke={2} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Local-only contact details autofill toggle + editable profile fields. */
function ContactDetailsRow({
  enabled,
  profile,
  onToggle,
  onChange
}: {
  enabled: boolean
  profile: ContactProfile
  onToggle: (v: boolean) => void
  onChange: (next: ContactProfile) => void
}) {
  const [draft, setDraft] = useState<ContactProfile>(profile)
  useEffect(() => setDraft(profile), [profile])

  const m = useMatch(
    'Fill in your contact details',
    'Your name, email, phone and address offered under matching form boxes'
  )
  if (!m.show) return null

  const commit = () => {
    if (JSON.stringify(draft) !== JSON.stringify(profile)) onChange(draft)
  }

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">Fill in your contact details</span>
          <span className="settings-row-hint">
            Offered under name, email, phone and address boxes. Kept only on this {deviceNoun()}.
          </span>
        </div>
        <Toggle checked={enabled} onChange={onToggle} />
      </div>
      <Reveal show={enabled} gap={12}>
        <div className="pw-contact-grid">
          <input
            className="shortcut-input"
            value={draft.fullName}
            placeholder="Full name"
            aria-label="Full name"
            onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input"
            value={draft.email}
            placeholder="Email address"
            spellCheck={false}
            aria-label="Email address"
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input"
            value={draft.phone}
            placeholder="Phone number"
            aria-label="Phone number"
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input"
            value={draft.country}
            placeholder="Country"
            aria-label="Country"
            onChange={(e) => setDraft({ ...draft, country: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input pw-contact-full"
            value={draft.street}
            placeholder="Street address"
            aria-label="Street address"
            onChange={(e) => setDraft({ ...draft, street: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input"
            value={draft.city}
            placeholder="City"
            aria-label="City"
            onChange={(e) => setDraft({ ...draft, city: e.target.value })}
            onBlur={commit}
          />
          <input
            className="shortcut-input"
            value={draft.postalCode}
            placeholder="Postal / ZIP code"
            aria-label="Postal code"
            onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })}
            onBlur={commit}
          />
        </div>
      </Reveal>
    </div>
  )
}

/**
 * An (i) beside a row's label: the one-line hint stays short, and this
 * holds the fuller explanation, shown on hover or keyboard focus.
 */
function InfoTip({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // Keep the 260px bubble inside the window; flip below near the top.
    const x = Math.min(Math.max(r.left + r.width / 2, 138), window.innerWidth - 138)
    const below = r.top < 90
    setPos({ x, y: below ? r.bottom + 6 : r.top - 6, below })
  }
  const hide = () => setPos(null)
  return (
    <span
      ref={ref}
      className="settings-info"
      tabIndex={0}
      role="img"
      aria-label={`About ${label}: ${text}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      <IconInfoCircle size={13} stroke={1.75} aria-hidden />
      {pos &&
        createPortal(
          <span
            className="settings-info-tip"
            role="tooltip"
            data-below={pos.below || undefined}
            style={{ left: pos.x, top: pos.y }}
          >
            {text}
          </span>,
          document.body
        )}
    </span>
  )
}

/** Label (and optional detail) on the left, its control on the right. */
function Row({
  label,
  badge,
  detail,
  hint,
  info,
  hintError,
  muted,
  children
}: {
  label: string
  badge?: string
  detail?: string
  hint?: string
  /** The longer explanation, shown in a tooltip beside the label. */
  info?: string
  hintError?: boolean
  muted?: boolean
  children?: React.ReactNode
}) {
  if (!useMatch(label, detail, hint, info).show) return null
  return (
    <div className="settings-row" data-muted={muted || undefined}>
      <div className="settings-row-text">
        <span className="settings-row-label">
          {label}
          {info && <InfoTip text={info} label={label} />}
          {badge && <span className="settings-badge">{badge}</span>}
        </span>
        {detail && <span className="settings-row-detail">{detail}</span>}
        {hint && (
          <span className="settings-row-hint" data-error={hintError || undefined}>
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

function Toggle({
  checked,
  disabled,
  onChange
}: {
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className="settings-toggle"
      onClick={() => !disabled && onChange(!checked)}
    >
      <span />
    </button>
  )
}

function formatRelativeSyncTime(ts: number | null): string {
  if (!ts) return 'Never synced yet'
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (sec < 10) return 'Synced just now'
  if (sec < 60) return `Synced ${sec}s ago`
  const min = Math.round(sec / 60)
  if (min < 60) return `Synced ${min}m ago`
  const hr = Math.round(min / 60)
  if (hr < 24) return `Synced ${hr}h ago`
  return `Synced on ${new Date(ts).toLocaleDateString()}`
}

function platformLabel(p: string): string {
  if (p === 'darwin') return 'macOS'
  if (p === 'win32') return 'Windows'
  if (p === 'linux') return 'Linux'
  return p
}

type SyncStep = 'email' | 'sent' | 'intro' | 'key' | 'confirm' | 'unlock' | 'reset' | 'syncing' | 'done'

const SYNC_EASE = [0.23, 1, 0.32, 1] as const
const KEY_GROUPS = 6
const RESEND_SECONDS = 30

/** Upper-cased key characters without the COOPER prefix or separators. */
function recoveryKeyChars(v: string): string {
  return v
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^COOPER/, '')
    .slice(0, KEY_GROUPS * 4)
}

/** Matches main's normalization (O → 0, I/L → 1) so a typed-back group compares fairly. */
function looseKeyChars(v: string): string {
  return recoveryKeyChars(v).replace(/O/g, '0').replace(/[IL]/g, '1')
}

function isSyncActive(state: SyncStatus['state']): boolean {
  return state === 'synced' || state === 'syncing' || state === 'offline' || state === 'error'
}

/** A short horizontal shake on a wrong answer; skipped under reduced motion. */
function shake(el: HTMLElement | null) {
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-5px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(-2px)' },
      { transform: 'translateX(0)' }
    ],
    { duration: 280, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  )
}

function AccountSyncSection({
  status,
  onChange
}: {
  status: SyncStatus | null
  onChange: (next: SyncStatus) => void
}) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const match = useMatch('Sync', 'Turn on sync', 'account sync email sign in magic link encrypted e2ee recovery key')

  if (!status) {
    return (
      <Group title="Sync" keywords="sync account">
        <Row label="Loading sync status…" muted />
      </Group>
    )
  }

  const active = isSyncActive(status.state)

  return (
    <>
      {active ? (
        <SyncDashboard status={status} onChange={onChange} />
      ) : (
        match.show && (
          <div className="settings-group" data-title="Sync">
            <div className="settings-row-block sync-hero">
              {status.state === 'signed-out' ? (
                <>
                  <div className="sync-hero-art" aria-hidden>
                    <IconDeviceLaptop size={34} stroke={1.5} />
                    <IconCloudFilled size={38} className="sync-hero-cloud" />
                    <IconDeviceDesktop size={34} stroke={1.5} />
                  </div>
                  <h3 className="sync-hero-title">Your Cooper, on every computer</h3>
                  <p className="sync-hero-copy">
                    Pick up a trail on your desktop exactly where you left it on your laptop.
                  </p>
                  <ul className="sync-benefits">
                    <li>
                      <IconBinaryTreeFilled size={15} aria-hidden /> Spaces, trails and pins
                    </li>
                    <li>
                      <IconSettingsFilled size={15} aria-hidden /> Settings and shortcuts
                    </li>
                    <li>
                      <IconLockFilled size={15} aria-hidden /> Passwords, end-to-end encrypted
                    </li>
                  </ul>
                  <button className="settings-btn settings-btn-primary sync-btn-lg" onClick={() => setSheetOpen(true)}>
                    Turn on sync
                  </button>
                  <span className="sync-hero-note">Only you can read what you sync.</span>
                </>
              ) : (
                <>
                  <h3 className="sync-hero-title">Finish turning on sync</h3>
                  <p className="sync-hero-copy">
                    Signed in as <strong>{status.email}</strong>.{' '}
                    {status.state === 'locked'
                      ? 'Enter your recovery key to unlock your synced data on this computer.'
                      : 'Create a recovery key to start syncing.'}
                  </p>
                  {status.lastError && <p className="sync-error">{status.lastError}</p>}
                  <div className="settings-row-actions">
                    <button
                      className="settings-btn"
                      onClick={async () => onChange(await api.syncSignOut())}
                    >
                      Sign out
                    </button>
                    <button className="settings-btn settings-btn-primary" onClick={() => setSheetOpen(true)}>
                      Continue
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )
      )}

      <SyncServerGroup status={status} onChange={onChange} />

      {createPortal(
        <MotionConfig reducedMotion="user">
          <AnimatePresence>
            {sheetOpen && (
              <SyncSetupSheet status={status} onChange={onChange} onClose={() => setSheetOpen(false)} />
            )}
          </AnimatePresence>
        </MotionConfig>,
        document.body
      )}
    </>
  )
}

function stepFor(status: SyncStatus): SyncStep {
  if (status.state === 'signed-out') return status.magicLinkPendingEmail ? 'sent' : 'email'
  if (status.state === 'needs-vault') return 'intro'
  if (status.state === 'locked') return 'unlock'
  return 'syncing'
}

/** One decision per screen: email → check inbox → recovery key (create or enter) → done. */
function SyncSetupSheet({
  status,
  onChange,
  onClose
}: {
  status: SyncStatus
  onChange: (next: SyncStatus) => void
  onClose: () => void
}) {
  const [step, setStep] = useState<SyncStep>(() => stepFor(status))
  const [email, setEmail] = useState(status.magicLinkPendingEmail ?? status.email ?? '')
  const [busy, setBusy] = useState(false)
  // A vault reset on another computer arrives as a locked state with an explanation.
  const [error, setError] = useState<string | null>(status.state === 'locked' ? status.lastError : null)
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [last4, setLast4] = useState('')
  const [groups, setGroups] = useState<string[]>(() => Array(KEY_GROUPS).fill(''))
  const [pasteOpen, setPasteOpen] = useState(false)
  const [paste, setPaste] = useState('')
  const [resendIn, setResendIn] = useState(0)
  /** Set when a fresh vault was made here (first computer or reset), so "done" can say what's next. */
  const [createdHere, setCreatedHere] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const shakeRef = useRef<HTMLDivElement>(null)
  const segRefs = useRef<(HTMLInputElement | null)[]>([])

  const go = (next: SyncStep) => {
    setError(null)
    setStep(next)
  }

  // The magic link opens Cooper by deep link; move on as soon as main reports the sign-in.
  useEffect(() => {
    if ((step === 'email' || step === 'sent') && status.state !== 'signed-out') go(stepFor(status))
    if (step === 'syncing' && status.state === 'synced') go('done')
  }, [status.state, step])

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(t)
  }, [copied])

  // Focus the first field of each screen, or the sheet itself.
  useEffect(() => {
    const el = sheetRef.current?.querySelector<HTMLElement>('[data-autofocus]') ?? sheetRef.current
    el?.focus({ preventScroll: true })
  }, [step])

  // While the key is on screen or data is moving, only the close button dismisses.
  const guarded = step === 'key' || step === 'confirm' || step === 'syncing' || busy

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
      shake(shakeRef.current)
    } finally {
      setBusy(false)
    }
  }

  const sendLink = () =>
    run(async () => {
      const next = await api.syncRequestMagicLink(email.trim())
      onChange(next)
      if (next.lastError) throw new Error(next.lastError)
      setResendIn(RESEND_SECONDS)
      go('sent')
    })

  const completeSignIn = (value: string) =>
    run(async () => {
      const next = await api.syncCompleteAuth(value)
      onChange(next)
      if (next.lastError) throw new Error(next.lastError)
    })

  const createVault = () =>
    run(async () => {
      try {
        const res = await api.syncCreateVault()
        onChange(res.status)
        setRecoveryKey(res.recoveryKey)
        setCreatedHere(true)
        go('key')
      } catch (e) {
        // Another computer made a vault in the meantime: switch to entering its key.
        const next = await api.getSyncStatus()
        onChange(next)
        if (next.state === 'locked') {
          go('unlock')
          setError(next.lastError)
          return
        }
        throw e
      }
    })

  const unlock = () =>
    run(async () => {
      const next = await api.syncUnlockVault(`COOPER-${groups.join('-')}`)
      onChange(next)
      if (next.lastError) throw new Error('That key doesn’t match this account. Check each group for typos.')
      go(next.state === 'synced' ? 'done' : 'syncing')
    })

  const resetVault = () =>
    run(async () => {
      const res = await api.syncResetVault()
      onChange(res.status)
      setRecoveryKey(res.recoveryKey)
      setCreatedHere(true)
      setGroups(Array(KEY_GROUPS).fill(''))
      go('key')
    })

  const checkLast4 = () => {
    const want = looseKeyChars(recoveryKey ?? '').slice(-4)
    if (looseKeyChars(last4) === want) go(status.state === 'synced' ? 'done' : 'syncing')
    else {
      setError('That’s not it. Check the key you saved, or go back to see it again.')
      shake(shakeRef.current)
    }
  }

  const saveKeyFile = () => {
    if (!recoveryKey) return
    const text =
      `Cooper Recovery Key\n\n${recoveryKey}\n\n` +
      `Account: ${status.email ?? ''}\nCreated: ${new Date().toLocaleDateString()}\n\n` +
      `You need this key to unlock your synced data on a new computer.\n` +
      `Cooper cannot recover it for you. Keep it in a password manager or somewhere safe.\n`
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    a.download = 'Cooper Recovery Key.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const onSegInput = (i: number, raw: string) => {
    const chars = recoveryKeyChars(raw)
    setError(null)
    if (chars.length > 4) {
      // A pasted key fills every box.
      const parts = chars.match(/.{1,4}/g) ?? []
      setGroups(Array.from({ length: KEY_GROUPS }, (_, j) => parts[j] ?? ''))
      segRefs.current[Math.min(KEY_GROUPS - 1, parts.length - 1)]?.focus()
      return
    }
    setGroups((g) => g.map((v, j) => (j === i ? chars : v)))
    if (chars.length === 4 && i < KEY_GROUPS - 1) segRefs.current[i + 1]?.focus()
  }

  const flow: SyncStep[] =
    step === 'unlock' || step === 'reset' ? ['email', 'sent', 'unlock'] : ['email', 'sent', 'intro', 'key', 'confirm']
  const at = step === 'reset' ? flow.length - 1 : flow.indexOf(step)
  const back: SyncStep | null =
    step === 'sent' ? 'email' : step === 'confirm' ? 'key' : step === 'reset' ? 'unlock' : null
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
  const keyGroups = recoveryKey ? recoveryKey.replace(/^COOPER-/, '').split('-') : []

  let body: React.ReactNode = null
  if (step === 'email')
    body = (
      <>
        <span className="sync-sheet-icon"><IconMail size={22} stroke={1.75} /></span>
        <h2>What’s your email?</h2>
        <p>We’ll send a link to sign in. No password to remember.</p>
        <div ref={shakeRef} className="sync-sheet-stack">
          <input
            data-autofocus
            type="email"
            className="sync-field"
            placeholder="you@example.com"
            autoComplete="email"
            value={email}
            aria-invalid={!!error || undefined}
            onChange={(e) => {
              setEmail(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => e.key === 'Enter' && emailOk && !busy && void sendLink()}
          />
          {error && <p className="sync-error">{error}</p>}
        </div>
        <div className="sync-sheet-foot">
          <button className="settings-btn settings-btn-primary sync-btn-lg" disabled={!emailOk || busy} onClick={() => void sendLink()}>
            {busy ? 'Sending…' : 'Send link'}
          </button>
        </div>
      </>
    )
  else if (step === 'sent')
    body = (
      <>
        <span className="sync-sheet-icon"><IconMail size={22} stroke={1.75} /></span>
        <h2>Check your email</h2>
        <p>
          Open the link we sent to <strong>{status.magicLinkPendingEmail ?? email}</strong> on this computer. This
          window moves on by itself.
        </p>
        <span className="sync-waiting">
          <span className="sync-pulse" aria-hidden /> Waiting for you to open the link…
        </span>
        {status.devMagicLinkUrl && (
          <button
            className="settings-btn"
            disabled={busy}
            onClick={() => void completeSignIn(status.devMagicLinkUrl!)}
          >
            Complete local dev sign-in
          </button>
        )}
        {error && !pasteOpen && <p className="sync-error">{error}</p>}
        {pasteOpen ? (
          <div ref={shakeRef} className="sync-sheet-stack">
            <div className="sync-input-row">
              <input
                data-autofocus
                className="sync-field sync-mono"
                placeholder="Paste the link from the email"
                value={paste}
                spellCheck={false}
                aria-invalid={!!error || undefined}
                onChange={(e) => {
                  setPaste(e.target.value)
                  setError(null)
                }}
                onKeyDown={(e) => e.key === 'Enter' && paste.trim() && !busy && void completeSignIn(paste)}
              />
              <button className="settings-btn settings-btn-primary" disabled={!paste.trim() || busy} onClick={() => void completeSignIn(paste)}>
                Sign in
              </button>
            </div>
            {error && <p className="sync-error">{error}</p>}
          </div>
        ) : (
          <span className="sync-hint">
            Opened the email on your phone?{' '}
            <button className="sync-link" onClick={() => setPasteOpen(true)}>
              Paste the link instead
            </button>
          </span>
        )}
        <div className="sync-sheet-foot">
          <button className="settings-btn sync-btn-quiet" disabled={resendIn > 0 || busy} onClick={() => void sendLink()}>
            {resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, '0')}` : 'Resend link'}
          </button>
        </div>
      </>
    )
  else if (step === 'intro')
    body = (
      <>
        <span className="sync-sheet-icon"><IconKeyFilled size={22} /></span>
        <h2>Create your recovery key</h2>
        <p>
          Cooper encrypts everything on this {deviceNoun()} before it syncs. The only way to unlock it somewhere else
          is a recovery key that <strong>only you</strong> have.
        </p>
        <p>If you lose it, Cooper can’t get your data back. That’s the point.</p>
        <div ref={shakeRef}>{error && <p className="sync-error">{error}</p>}</div>
        <div className="sync-sheet-foot">
          <button data-autofocus className="settings-btn settings-btn-primary sync-btn-lg" disabled={busy} onClick={() => void createVault()}>
            {busy ? 'Creating your key…' : 'Create key'}
          </button>
        </div>
      </>
    )
  else if (step === 'key')
    body = (
      <>
        <h2>Save your recovery key</h2>
        <p>Put it in your password manager, or save the file somewhere you’ll find it.</p>
        <div className="sync-keybox" aria-label={`Recovery key ${recoveryKey ?? ''}`}>
          <span className="sync-keybox-label">Cooper recovery key</span>
          {keyGroups.map((g, i) => (
            <span key={i}>{g}</span>
          ))}
        </div>
        <div className="sync-key-actions">
          <button
            className="settings-btn settings-btn-icon"
            onClick={() => {
              void navigator.clipboard.writeText(recoveryKey ?? '')
              setCopied(true)
            }}
          >
            {copied ? <IconCheck size={13} stroke={2} aria-hidden /> : <IconCopy size={13} stroke={1.75} aria-hidden />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button className="settings-btn settings-btn-icon" onClick={saveKeyFile}>
            <IconDownload size={13} stroke={1.75} aria-hidden /> Save as file
          </button>
        </div>
        <div className="sync-sheet-foot">
          <button data-autofocus className="settings-btn settings-btn-primary sync-btn-lg" onClick={() => go('confirm')}>
            I’ve saved it
          </button>
        </div>
      </>
    )
  else if (step === 'confirm')
    body = (
      <>
        <h2>Check you saved it</h2>
        <p>
          Type the <strong>last four characters</strong> of your recovery key.
        </p>
        <div ref={shakeRef} className="sync-sheet-stack sync-center">
          <input
            data-autofocus
            className="sync-field sync-mono sync-last4"
            maxLength={4}
            spellCheck={false}
            autoComplete="off"
            aria-label="Last four characters of your recovery key"
            aria-invalid={!!error || undefined}
            value={last4}
            onChange={(e) => {
              setLast4(recoveryKeyChars(e.target.value).slice(0, 4))
              setError(null)
            }}
            onKeyDown={(e) => e.key === 'Enter' && last4.length === 4 && checkLast4()}
          />
          {error ? (
            <p className="sync-error">{error}</p>
          ) : (
            <span className="sync-hint sync-mono">COOPER-····-····-····-····-····-????</span>
          )}
        </div>
        <div className="sync-sheet-foot">
          <button className="settings-btn sync-btn-quiet" onClick={() => go('key')}>
            Show key again
          </button>
          <button className="settings-btn settings-btn-primary sync-btn-lg" disabled={last4.length !== 4} onClick={checkLast4}>
            Finish
          </button>
        </div>
      </>
    )
  else if (step === 'unlock')
    body = (
      <>
        <span className="sync-sheet-icon"><IconLockFilled size={22} /></span>
        <h2>Enter your recovery key</h2>
        <p>
          You saved it when you first turned on sync{status.email ? <> for <strong>{status.email}</strong></> : null}.
          Paste it into the first box.
        </p>
        <div ref={shakeRef} className="sync-sheet-stack">
          <div className="sync-seg">
            {groups.map((g, i) => (
              <input
                key={i}
                ref={(el) => {
                  segRefs.current[i] = el
                }}
                data-autofocus={i === 0 || undefined}
                className="sync-field sync-mono"
                spellCheck={false}
                autoComplete="off"
                aria-label={`Recovery key, group ${i + 1} of ${KEY_GROUPS}`}
                aria-invalid={!!error || undefined}
                value={g}
                onChange={(e) => onSegInput(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && !g && i > 0) segRefs.current[i - 1]?.focus()
                  if (e.key === 'Enter' && groups.join('').length === KEY_GROUPS * 4 && !busy) void unlock()
                }}
              />
            ))}
          </div>
          {error && <p className="sync-error">{error}</p>}
        </div>
        <div className="sync-sheet-foot">
          <button className="settings-btn sync-btn-quiet" onClick={() => go('reset')}>
            Lost your key?
          </button>
          <button
            className="settings-btn settings-btn-primary sync-btn-lg"
            disabled={busy || groups.join('').length !== KEY_GROUPS * 4}
            onClick={() => void unlock()}
          >
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        </div>
      </>
    )
  else if (step === 'reset')
    body = (
      <>
        <h2>Start over without your key?</h2>
        <div className="sync-danger">
          <ul>
            <li>The encrypted copy in the cloud is erased</li>
            <li>This {deviceNoun()}’s data becomes the new copy</li>
            <li>Your other computers need the new key to keep syncing</li>
          </ul>
        </div>
        <p>If another computer is still signed in, you can find your current key there in Settings › Account &amp; Sync.</p>
        <div ref={shakeRef}>{error && <p className="sync-error">{error}</p>}</div>
        <div className="sync-sheet-foot">
          <button data-autofocus className="settings-btn sync-btn-quiet" onClick={() => go('unlock')}>
            Back
          </button>
          <button className="settings-btn sync-btn-danger sync-btn-lg" disabled={busy} onClick={() => void resetVault()}>
            {busy ? 'Starting over…' : 'Erase and start over'}
          </button>
        </div>
      </>
    )
  else if (step === 'syncing')
    body = (
      <>
        <span className="sync-sheet-icon">
          <IconRefresh size={22} stroke={1.75} className={status.state === 'syncing' ? 'sync-spin' : undefined} />
        </span>
        <h2>{status.state === 'offline' ? 'Waiting for a connection' : status.state === 'error' ? 'Sync hit a problem' : 'Syncing…'}</h2>
        <p>
          {status.state === 'offline'
            ? 'You’re set up. Cooper will sync as soon as you’re back online.'
            : status.state === 'error'
              ? status.lastError
              : 'You can close this. Sync keeps going in the background.'}
        </p>
        {status.state === 'syncing' && <div className="sync-progress" aria-hidden><i /></div>}
        <div className="sync-sheet-foot">
          {status.state === 'error' && (
            <button className="settings-btn" disabled={busy} onClick={() => void run(async () => onChange(await api.syncNow()))}>
              Try again
            </button>
          )}
          <button className="settings-btn settings-btn-primary sync-btn-lg" onClick={onClose}>
            Close
          </button>
        </div>
      </>
    )
  else if (step === 'done')
    body = (
      <>
        <div className="sync-done">
          <svg className="sync-done-check" viewBox="0 0 56 56" aria-hidden>
            <circle cx="28" cy="28" r="28" />
            <path d="m18 29 7 7 13-14" />
          </svg>
          <h2>You’re all set</h2>
          <p>
            {createdHere
              ? 'Sign in on your other computers with the same email. They’ll ask for your recovery key once.'
              : 'Everything from your other computers is here now.'}
          </p>
        </div>
        <div className="sync-sheet-foot">
          <button data-autofocus className="settings-btn settings-btn-primary sync-btn-lg" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    )

  return (
    <m.div
      className="sync-scrim"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } }}
      exit={{ opacity: 0, transition: { duration: 0.15, ease: 'easeOut' } }}
      onMouseDown={(e) => e.target === e.currentTarget && !guarded && onClose()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        // Esc closes this sheet, not Settings.
        e.stopPropagation()
        if (!busy) onClose()
      }}
    >
      <m.div
        ref={sheetRef}
        className="sync-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Turn on sync"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: 0.22, ease: SYNC_EASE } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15, ease: 'easeOut' } }}
      >
        <div className="sync-sheet-head">
          {back ? (
            <button className="sync-icon-btn" aria-label="Back" onClick={() => go(back)}>
              <IconChevronLeft size={16} stroke={1.75} />
            </button>
          ) : (
            <span className="sync-icon-btn" aria-hidden />
          )}
          {at >= 0 && (
            <div className="sync-dots" aria-hidden>
              {flow.map((f, i) => (
                <i key={f} data-on={i <= at || undefined} />
              ))}
            </div>
          )}
          <button className="sync-icon-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} stroke={1.75} />
          </button>
        </div>
        <m.div
          key={step}
          className="sync-sheet-body"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: SYNC_EASE } }}
        >
          {body}
        </m.div>
      </m.div>
    </m.div>
  )
}

function SyncDashboard({ status, onChange }: { status: SyncStatus; onChange: (next: SyncStatus) => void }) {
  const [busy, setBusy] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [shownKey, setShownKey] = useState<string | null>(null)
  const [keyMissing, setKeyMissing] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(t)
  }, [copied])

  const act = async (fn: () => Promise<SyncStatus>) => {
    setBusy(true)
    try {
      onChange(await fn())
    } finally {
      setBusy(false)
    }
  }

  const syncing = status.state === 'syncing'
  const headline =
    status.state === 'offline' ? 'Offline' : status.state === 'error' ? 'Sync needs attention' : 'Sync is on'
  const detail = syncing
    ? 'Syncing…'
    : status.state === 'offline'
      ? 'Changes will sync when you’re back online'
      : `${formatRelativeSyncTime(status.lastSyncedAt)}${status.pendingCount > 0 ? ` · ${status.pendingCount} waiting` : ''}`
  const others = status.devices.filter((d) => !d.current)
  const computers = Math.max(1, status.devices.length)

  return (
    <>
      <Group title="Sync" keywords="account sync email status sign out encrypted">
        <div className="settings-row-block sync-dash" data-state={status.state}>
          <span className="sync-status-icon" aria-hidden>
            {syncing ? (
              <IconRefresh size={18} stroke={2} className="sync-spin" />
            ) : status.state === 'error' || status.state === 'offline' ? (
              <IconAlertCircle size={18} stroke={2} />
            ) : (
              <IconCheck size={18} stroke={2.25} />
            )}
          </span>
          <div className="settings-row-text">
            <span className="sync-dash-title">{headline}</span>
            <span className="settings-row-hint">
              {status.email} · {detail}
            </span>
            <span className="sync-chips">
              <span className="settings-badge">
                <IconShieldFilled size={10} aria-hidden /> End-to-end encrypted
              </span>
              <span className="settings-badge">
                {computers} {computers === 1 ? 'computer' : 'computers'}
              </span>
            </span>
          </div>
          <div className="settings-row-actions sync-dash-actions">
            <button className="settings-btn settings-btn-icon" disabled={busy || syncing} onClick={() => void act(api.syncNow)}>
              <IconRefresh size={13} stroke={1.75} aria-hidden /> Sync now
            </button>
            <button className="settings-btn" disabled={busy} onClick={() => setConfirmSignOut(true)}>
              Sign out…
            </button>
          </div>
        </div>
        {status.state === 'error' && status.lastError && (
          <div className="settings-row-block sync-note">
            <p className="sync-error">{status.lastError}</p>
          </div>
        )}
        {confirmSignOut && (
          <div className="settings-row-block sync-note">
            <span className="settings-row-label">Sign out of sync on this {deviceNoun()}?</span>
            <span className="settings-row-hint">
              Your trails, pins and passwords stay here. Changes stop syncing until you sign in again.
            </span>
            <div className="settings-row-actions">
              <button className="settings-btn" onClick={() => setConfirmSignOut(false)}>
                Cancel
              </button>
              <button
                className="settings-btn sync-btn-danger"
                disabled={busy}
                onClick={() => void act(api.syncSignOut).then(() => setConfirmSignOut(false))}
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </Group>

      <Group title="What Syncs" keywords="trails spaces pins folders settings passwords sync">
        <Row label="Spaces, pins & trails" hint="Trail trees, folders, sections and pinned tabs.">
          <Toggle
            checked={status.categories.trails}
            onChange={async (v) => onChange(await api.syncSetCategories({ trails: v }))}
          />
        </Row>
        <Row
          label="Settings & shortcuts"
          hint="Appearance, search engine and keybindings."
          info="Your downloads folder and proxy stay on this computer."
        >
          <Toggle
            checked={status.categories.settings}
            onChange={async (v) => onChange(await api.syncSetCategories({ settings: v }))}
          />
        </Row>
        <Row label="Passwords" hint="Only readable on computers you’ve unlocked.">
          <Toggle
            checked={status.categories.passwords}
            onChange={async (v) => onChange(await api.syncSetCategories({ passwords: v }))}
          />
        </Row>
      </Group>

      <Group title="Computers" keywords="devices machines revoke remove">
        <Row label={status.deviceName} badge="This computer" hint={`${platformLabel(api.platform)} · ${detail}`} />
        {others.map((d) => (
          <Row
            key={d.id}
            label={d.name}
            hint={`${platformLabel(d.platform)} · Last active ${new Date(d.lastSeenAt).toLocaleString()}`}
          >
            {confirmRemove === d.id ? (
              <div className="settings-row-actions">
                <button className="settings-btn" onClick={() => setConfirmRemove(null)}>
                  Cancel
                </button>
                <button
                  className="settings-btn sync-btn-danger"
                  disabled={busy}
                  onClick={() => void act(() => api.syncRevokeDevice(d.id)).then(() => setConfirmRemove(null))}
                >
                  Remove
                </button>
              </div>
            ) : (
              <button className="settings-btn" disabled={busy} onClick={() => setConfirmRemove(d.id)}>
                Remove…
              </button>
            )}
          </Row>
        ))}
        {confirmRemove && (
          <div className="settings-row-block sync-note">
            <span className="settings-row-hint">
              It stops syncing right away and needs the recovery key to rejoin. Data already on it stays there.
            </span>
          </div>
        )}
      </Group>

      <Group title="Recovery Key" keywords="recovery key backup e2ee encryption">
        <Row
          label="Recovery key"
          hint={keyMissing ? 'Not stored on this computer.' : 'Unlocks your data on a new computer. Cooper can’t reset it.'}
          hintError={keyMissing}
          info={`Your vault key is kept on this ${deviceNoun()} in ${keychainName()}.`}
        >
          {shownKey ? (
            <button className="settings-btn" onClick={() => setShownKey(null)}>
              Hide
            </button>
          ) : (
            <button
              className="settings-btn"
              onClick={async () => {
                const key = await api.syncRevealRecoveryKey()
                setKeyMissing(!key)
                setShownKey(key)
              }}
            >
              Show…
            </button>
          )}
        </Row>
        {shownKey && (
          <div className="settings-row-block sync-note sync-note-row">
            <code className="sync-mono sync-key-inline">{shownKey}</code>
            <button
              className="settings-btn settings-btn-icon"
              onClick={() => {
                void navigator.clipboard.writeText(shownKey)
                setCopied(true)
              }}
            >
              {copied ? <IconCheck size={13} stroke={2} aria-hidden /> : <IconCopy size={13} stroke={1.75} aria-hidden />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </Group>
    </>
  )
}

function SyncServerGroup({ status, onChange }: { status: SyncStatus; onChange: (next: SyncStatus) => void }) {
  const [draft, setDraft] = useState(status.serverUrl)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setDraft(status.serverUrl), [status.serverUrl])
  const changed = draft.trim() !== '' && draft.trim() !== status.serverUrl
  const save = async () => {
    setError(null)
    try {
      onChange(await api.syncSetServerUrl(draft))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid server URL.')
    }
  }
  return (
    <Group title="Advanced" collapsible keywords="sync server cloudflare worker url self host custom">
      <Row
        label="Sync server"
        hint={error ?? 'Self-hosting? Point Cooper at your own Cloudflare Worker.'}
        hintError={!!error}
      >
        <input
          type="url"
          className="shortcut-input sync-mono sync-server-input"
          value={draft}
          spellCheck={false}
          placeholder="https://cooper-sync.example.workers.dev"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && changed && void save()}
        />
        {changed && (
          <button className="settings-btn" onClick={() => void save()}>
            Save
          </button>
        )}
      </Row>
    </Group>
  )
}
