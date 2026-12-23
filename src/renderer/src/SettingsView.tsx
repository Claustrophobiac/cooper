import { AgentManager, stoppedNote } from './AgentManager'
import { IconAgentWink } from './AgentFace'
import { featuresFor } from '../../shared/features'
import { PasswordManager } from './PasswordManager'
import {
  IconAlertCircle,
  IconArrowRight,
  IconPencil,
  IconRemoveFromSpace,
  IconStack,
  IconPath,
  IconChevronDown,
  IconChevronRight,
  IconBolt,
  IconClick,
  IconCommand,
  IconDots,
  IconExternalLink,
  IconCircleArrowDown,
  IconCircleCheck,
  IconFolderSolid,
  IconGift,
  IconInfoCircle,
  IconKey,
  IconKeyboard,
  IconLock,
  IconMail,
  IconAppWindow,
  IconPictureInPicture,
  IconSparkles,
  IconLoader2,
  IconMinus,
  IconPalette,
  IconPlus,
  IconPuzzle,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconSettings,
  IconShield,
  IconTrash,
  IconUser,
  IconWorld,
  IconX
} from './icons'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  APP_ICON_CHOICES,
  DEFAULT_ZOOM_OPTIONS,
  MAILTO_HANDLERS,
  SEARCH_ENGINES,
  MEMORY_MODES,
  type AppIcon,
  type MemoryMode,
  type AutoFoldMode,
  type ClearOnQuitMode,
  type CmdClickLinkMode,
  type ContactProfile,
  type DownloadsClickMode,
  type MailtoHandlerId,
  type MiddleClickRowMode,
  type NewPathPosition,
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
  type PathIconMode
} from '../../shared/settings'
import {
  altClickLabel,
  deviceNoun,
  isLinux,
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
import { resolveMailto } from '../../shared/url'
import {
  SPACE_HUES,
  SPACE_VIVID_MAX,
  SPACE_VIVID_MIN,
  type AboutLink,
  type AppInfo,
  type ClearDataScope,
  type DefaultBrowserStatus,
  type ExtensionInfo,
  type ImportRecord,
  type PasswordVaultStatus,
  type PrivacyStats,
  type SectionSummary,
  type SettingsSection,
  type Space,
  type UpdateState
} from '../../shared/types'
import {
  CHANGELOG,
  type ChangelogEntry,
  type ChangelogHighlight,
  type ChangelogIcon
} from '../../shared/changelog'
import { CooperLogotype } from './CooperLogo'
import protonPassIcon from './assets/ext-proton-pass.png'
import bitwardenIcon from './assets/ext-bitwarden.png'
import dashlaneIcon from './assets/ext-dashlane.png'
import stableAppIcon from '../../main/assets/cooper-win.png'
import betaAppIcon from '../../main/assets/cooper-beta-win.png'
import devAppIcon from '../../main/assets/cooper-dev-win.png'
import chromeAppIcon from '../../main/assets/cooper-chrome.png'
import liquidAppIcon from '../../main/assets/cooper-liquid.png'
import { SpaceOrb } from './SpaceOrb'
import { COLORWAY_CHOICES, COLORWAY_TINT, GRAPHITE_HUE, colorwayTint, colorwayUsesHue, hueName, oklchToHex, oklchToSrgb, paintRoot, sidebarTextContrast } from './tint'
import { ThumbDrawing } from './ThumbDrawing'

const api = window.cooper

type Page = SettingsSection

interface NavItem {
  id: Page
  label: string
  icon: typeof IconSettings | typeof IconAgentWink
  /** Draws a subtle divider above this section in the sidebar. */
  divide?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { id: 'general', label: 'General', icon: IconSettings },
  { id: 'appearance', label: 'Appearance', icon: IconPalette },
  { id: 'profiles', label: 'Profiles & Spaces', icon: IconUser },
  { id: 'paths', label: 'Paths', icon: IconPath },
  { id: 'browsing', label: 'Browsing', icon: IconWorld },
  { id: 'privacy', label: 'Privacy', icon: IconShield, divide: true },
  { id: 'passwords', label: 'Passwords', icon: IconKey },
  { id: 'extensions', label: 'Extensions', icon: IconPuzzle },
  { id: 'shortcuts', label: 'Keyboard & Mouse', icon: IconKeyboard },
  { id: 'developer', label: 'Agent', icon: IconAgentWink },
  { id: 'whatsnew', label: 'What’s New', icon: IconGift, divide: true },
  { id: 'about', label: 'About', icon: IconInfoCircle }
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

/** What's New starts with this many releases; the rest are a click away. */
const RECENT_RELEASES = 5

/** Commands listed at once while picking one to give a shortcut. */
const COMMAND_CHOICES = 8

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

/** ⌘, settings: a page of its own that stands where the page does, like Downloads. */
export function SettingsView() {
  const [open, setOpen] = useState(false)
  /** Open, but another page is showing. */
  const [hidden, setHidden] = useState(false)
  const [s, setS] = useState<Settings | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null)
  const [sections, setSections] = useState<SectionSummary[]>([])
  const [hosts, setHosts] = useState('')
  const [customFilters, setCustomFilters] = useState('')
  const [agentsEnabled, setAgentsEnabled] = useState(false)
  const [agentNotice, setAgentNotice] = useState('')
  const [agentBusy, setAgentBusy] = useState(false)
  async function manageAgents(action: Parameters<typeof api.agentAccess>[0]) {
    if (action !== 'status') setAgentBusy(true)
    try {
      setAgentsEnabled(await api.agentAccess(action))
      setAgentNotice('')
    } catch {
      if (action !== 'status') setAgentNotice('Could not update Agent Access. Reopen settings and try again.')
    } finally {
      if (action !== 'status') setAgentBusy(false)
    }
  }
  useEffect(() => {
    if (open) void manageAgents('status')
  }, [open])
  const [privacyStats, setPrivacyStats] = useState<PrivacyStats | null>(null)
  const [updatingFilters, setUpdatingFilters] = useState(false)
  const [vaultStatus, setVaultStatus] = useState<PasswordVaultStatus | null>(null)
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [loadingUnpacked, setLoadingUnpacked] = useState(false)
  const [reloadingExtId, setReloadingExtId] = useState<string | null>(null)
  const [extError, setExtError] = useState<string | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [defaultStatus, setDefaultStatus] = useState<DefaultBrowserStatus | null>(null)
  const [updateState, setUpdateState] = useState<UpdateState | null>(null)
  const [lastImport, setLastImport] = useState<ImportRecord | null>(null)
  const [unseenNotes, setUnseenNotes] = useState(false)
  const [page, setPage] = useState<Page>('about')
  const [q, setQ] = useState('')
  const [allReleases, setAllReleases] = useState(false)
  /** What's typed while picking a command to give a shortcut; null when not picking. */
  const [commandQ, setCommandQ] = useState<string | null>(null)
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null)
  const [heldMods, setHeldMods] = useState('')
  const [shortcutNotice, setShortcutNotice] = useState<{ id: ShortcutId; text: string } | null>(null)

  useEffect(() => {
    if (!open || hidden || !s?.adBlock || (page !== 'privacy' && !q)) return
    let active = true
    const refresh = async () => {
      const stats = await api.getPrivacyStats()
      if (active) setPrivacyStats(stats)
    }
    void refresh()
    const timer = setInterval(refresh, privacyStats?.filters.updating ? 1500 : 30000)
    return () => { active = false; clearInterval(timer) }
  }, [open, hidden, s?.adBlock, page, !!q, privacyStats?.filters.updating])

  const lastSpaceSig = useRef('')
  const lastUpdateSig = useRef('')
  const rootRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  openRef.current = open
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden
  const finishRef = useRef(() => {})
  /** Matching rows per page while searching, read off what's rendered. */
  const [hits, setHits] = useState<Partial<Record<Page, number>>>({})
  /** A group to scroll to once the page it's on has rendered. */
  const pendingGroup = useRef<string | null>(null)
  const pendingRow = useRef<string | undefined>(undefined)
  const searchRef = useRef<HTMLInputElement>(null)
  /** Focus the search once it has rendered. */
  const pendingSearch = useRef(false)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'default-browser-changed') {
          setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: c.isDefaultBrowser } : cur))
          if (c.isDefaultBrowser) setDefaultStatus('default')
          return
        }
        if (c.type === 'agent-access-changed') {
          setAgentsEnabled(c.enabled)
          if (!c.enabled) setAgentNotice('Agent access stopped')
          return
        }
        if (c.type === 'settings-hide') {
          finishRef.current()
          setHidden(true)
          return
        }
        if (c.type === 'settings-close') {
          setOpen(false)
          return
        }
        if (c.type !== 'settings-open') return
        // Asked for again with no section in mind: stay where you were.
        const stay = openRef.current && !c.section
        if (stay && !hiddenRef.current) {
          searchRef.current?.focus({ preventScroll: true })
          return
        }
        // Ready to search, unless it's opened at a setting, which takes the focus itself.
        pendingSearch.current = !c.target
        setOpen(true)
        setHidden(false)
        if (!stay) {
          arriveAt = pendingGroup.current = c.target?.group ?? null
          pendingRow.current = c.target?.row
          setPage(c.section ?? 'about')
          setQ('')
          setAllReleases(false)
          setCommandQ(null)
        }
        setExtError(null)
        setDefaultStatus(null)
        void Promise.all([
          api.getSettings(),
          api.getPrivacyStats(),
          api.getPasswordVaultStatus(),
          api.listExtensions(),
          api.listSections(),
          api.getAppInfo(),
          api.ready(),
          api.lastImport()
        ]).then(([v, stats, vault, extList, secList, appInfo, snap, recentImport]) => {
          setLastImport(recentImport)
          setS(v)
          setHosts(v.signInHosts.join('\n'))
          setCustomFilters(v.adBlockCustomFilters)
          setPrivacyStats(stats)
          setVaultStatus(vault)
          setExts(extList)
          setSections(secList)
          setInfo(appInfo)
          setUpdateState(snap.update)
          setUnseenNotes(snap.whatsNewUnseen)
          lastUpdateSig.current = JSON.stringify(snap.update)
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
        setUnseenNotes(snap.whatsNewUnseen)
        const updateSig = JSON.stringify(snap.update)
        if (updateSig !== lastUpdateSig.current) {
          lastUpdateSig.current = updateSig
          setUpdateState(snap.update)
        }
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

  // State only carries the active profile's Spaces, so edits made here ask for the full list again.
  const refreshSections = useCallback(async () => setSections(await api.listSections()), [])

  // Tinted like the sidebar: the active space's hue, in the chosen colorway.
  const activeSpace = spaces.find((x) => x.id === activeSpaceId)
  const activeHue = activeSpace?.hue
  const activeVivid = activeSpace?.vivid
  useEffect(() => {
    if (activeHue !== undefined) paintRoot(activeHue, s?.colorway, activeVivid)
  }, [activeHue, activeVivid, s?.colorway])

  const update = async (patch: Partial<Settings>, animatePageFrame = false) => {
    const next = await api.updateSettings(patch, animatePageFrame)
    setS(next)
    return next
  }
  const saveHosts = () => update({ signInHosts: hosts.split(/[\s,]+/).filter(Boolean) })
  const saveCustomFilters = async () => {
    await update({ adBlockCustomFilters: customFilters })
    setPrivacyStats(await api.getPrivacyStats())
  }
  // However it's left, main says so and the drafts are saved here.
  const close = () => void api.closeSettings()
  finishRef.current = () => {
    setRecordingId(null)
    if (s && hosts !== s.signInHosts.join('\n')) void saveHosts()
    if (s && customFilters !== s.adBlockCustomFilters) void saveCustomFilters()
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
      if (e.key === 'Escape' && document.querySelector('select:open, dialog[open]')) return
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

  // The page scrolls as a whole, so each section starts back at the top.
  useLayoutEffect(() => {
    rootRef.current?.scrollTo({ top: 0 })
  }, [page, searchingNow])

  useLayoutEffect(() => {
    const title = pendingGroup.current
    if (!title || q || !open || !s) return
    pendingGroup.current = null
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-title="${CSS.escape(title)}"]`)
    const label = pendingRow.current?.toLowerCase()
    pendingRow.current = undefined
    const row = label && Array.from(el?.querySelectorAll('.settings-row-label') ?? [])
      .find(item => item.textContent?.trim().toLowerCase().startsWith(label))?.closest<HTMLElement>('.settings-row, .settings-row-block')
    const destination = row || el
    if (!destination) return
    destination.scrollIntoView({ block: row ? 'center' : 'start' })
    if (label) {
      destination.tabIndex = -1
      destination.focus({ preventScroll: true })
    }
  }, [page, q, open, s])

  useLayoutEffect(() => {
    if (!pendingSearch.current || !open || hidden || !s) return
    pendingSearch.current = false
    searchRef.current?.focus({ preventScroll: true })
  }, [open, hidden, s])

  const goTo = (id: Page, group?: string) => {
    pendingGroup.current = group ?? null
    arriveAt = group ?? null
    setQ('')
    setPage(id)
  }

  // Opening What's New is what counts as seeing it.
  useEffect(() => {
    if (open && unseenNotes && page === 'whatsnew' && !q.trim()) {
      setUnseenNotes(false)
      void api.markWhatsNewSeen()
    }
  }, [open, unseenNotes, page, q])

  if (!open || !s) return null

  const searching = q.trim() !== ''
  const title = searching ? 'Results' : NAV_ITEMS.find((p) => p.id === page)!.label
  const show = (id: Page) => searching || page === id
  const customZoomHosts = Object.keys(s.zoom)

  return (
    <LazyMotion features={domAnimation}>
      <m.main
        className="settings"
        ref={rootRef}
        aria-labelledby="settings-title"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15, ease: revealEase }}
      >
        <div className="settings-inner">
        <nav className="settings-nav" aria-label="Settings">
          <label className="settings-search">
            <IconSearch size={14} aria-hidden />
            <input
              ref={searchRef}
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
                  {id === 'whatsnew' && unseenNotes && !searching && (
                    <span className="new-dot" aria-label="New" />
                  )}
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
                <Group title="Your browser" keywords="default import chrome arc safari firefox bookmarks history migrate">
                  <Row
                    label="Default browser"
                    keywords="open links from other apps mail slack make default"
                    hint={(() => {
                      const appLabel = info?.channel === 'beta' ? 'Cooper Beta' : 'Cooper'
                      if (info?.isDefaultBrowser) return undefined
                      if (info?.channel === 'dev' || defaultStatus === 'unsupported-dev') {
                        return 'Install Cooper to set it as your default browser.'
                      }
                      if (defaultStatus === 'prompted') {
                        return isMac()
                          ? `Confirm in the macOS prompt to make ${appLabel} your default.`
                          : `Confirm in the system prompt to make ${appLabel} your default.`
                      }
                      if (defaultStatus === 'opened-settings') {
                        return isMac()
                          ? `Choose ${appLabel} under Default web browser in System Settings.`
                          : isWin()
                            ? `Choose ${appLabel} and click Set default in Windows Settings.`
                            : `Choose ${appLabel} as your default web browser in System Settings.`
                      }
                      if (defaultStatus === 'failed') {
                        return isMac()
                          ? `Could not switch automatically. Choose ${appLabel} in System Settings → Desktop & Dock.`
                          : `Could not switch automatically. Choose ${appLabel} in your system’s Default Apps settings.`
                      }
                      return undefined
                    })()}
                  >
                    <div className="settings-inline">
                      {!info?.isDefaultBrowser &&
                        info?.channel !== 'dev' &&
                        (isMac() || isWin() || isLinux()) &&
                        (defaultStatus === 'prompted' || defaultStatus === 'opened-settings' || defaultStatus === 'failed') && (
                          <button
                            className="settings-btn"
                            onClick={() => void api.openDefaultBrowserSettings()}
                          >
                            {isWin() ? 'Windows Settings…' : 'System Settings…'}
                          </button>
                        )}
                      <button
                        className="settings-btn"
                        disabled={info?.isDefaultBrowser || info?.channel === 'dev'}
                        onClick={async () => {
                          const res = await api.setDefaultBrowser()
                          setDefaultStatus(res.status)
                          setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: res.isDefaultBrowser } : cur))
                        }}
                      >
                        {info?.isDefaultBrowser ? 'Default' : 'Make default'}
                      </button>
                    </div>
                  </Row>
                  <Row
                    label="Import browser data"
                    keywords="bring things over open tabs bookmarks pins history passwords from another browser"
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
                <Group title="Links from other apps" keywords="external links mail slack email mailto gmail fastmail outlook proton hey">
                  <Row
                    label="Email app"
                    keywords="email links open in mailto"
                    info={`Pick a webmail like Gmail to write emails in a new path, instead of opening ${isMac() ? "your Mac’s" : "the default"} mail app.`}
                  >
                    <select
                      aria-label="Email app"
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
                    label="Profile for external links"
                    keywords="open links from other apps in profile Mail Slack"
                    info="Links you click in Mail, Slack and other apps start a new path in this profile."
                  >
                    <select
                      aria-label="Profile for external links"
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
                    label="Reuse open pages for external links"
                    keywords="go to a path that has the page switch to an open page instead"
                    info="A link from another app switches to that page if it’s already open, instead of opening a new path."
                  >
                    <Toggle checked={s.reuseExistingPath} onChange={(v) => update({ reuseExistingPath: v })} />
                  </Row>
                </Group>
                <Group title="Downloads" keywords="saving folder location file">
                  <Row
                    label="Download folder"
                    keywords="Save to"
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
                    keywords="show save dialog for every download file name location"
                  >
                    <Toggle checked={s.askWhereToSave} onChange={(v) => update({ askWhereToSave: v })} />
                  </Row>
                </Group>
                <Group title="Performance" keywords="unload ram warm background sleep audio music sound preload pinned tabs">
                  <Row
                    label="Memory usage"
                    info={`${MEMORY_MODES[s.memoryMode].hint} Pages playing audio stay loaded. Choose Keep Loaded in a page’s menu to keep it ready.`}
                  >
                    <select
                      aria-label="Memory usage"
                      value={s.memoryMode}
                      onChange={(e) => update({ memoryMode: e.target.value as MemoryMode })}
                    >
                      {Object.entries(MEMORY_MODES).map(([value, mode]) => (
                        <option key={value} value={value}>{mode.label}</option>
                      ))}
                    </select>
                  </Row>
                  <Row label="Preload pinned tabs"
                    keywords="Smart prepares frequently used pins. Always prepares all eligible pins in this profile."
                    info="Sites may be contacted using your signed-in session before you open them. Memory Saver pauses automatic loading. Keep Loaded overrides Off and Memory Saver.">
                    <select aria-label="Preload pinned tabs" value={s.pinPreload}
                      onChange={e => update({ pinPreload: e.target.value as typeof s.pinPreload })}>
                      <option value="off">Off</option>
                      <option value="smart">Smart</option>
                      <option value="always">Always</option>
                    </select>
                  </Row>
                </Group>
                <Group
                  title="Advanced"
                  collapsible
                  count={5}
                  keywords="quit confirm startup downloads button popover path"
                >
                  <Row
                    label="Confirm before quitting"
                    keywords={`Ask before ${isMac() ? '⌘Q or ' : ''}Quit Cooper closes the browser.`}
                  >
                    <Toggle checked={s.confirmQuit} onChange={(v) => update({ confirmQuit: v })} />
                  </Row>
                  <Row label="When Cooper opens" keywords="on startup what Cooper shows when you open it">
                    <select
                      aria-label="When Cooper opens"
                      value={s.startupMode}
                      onChange={(e) => update({ startupMode: e.target.value as StartupMode })}
                    >
                      <option value="restore">Restore last path</option>
                      <option value="new-path">Start a new path</option>
                    </select>
                  </Row>
                  <Row
                    label="Always show the downloads button"
                    keywords="Keep the downloads button in the sidebar."
                    info="When off, the downloads button only appears once you have downloads."
                  >
                    <Toggle
                      checked={s.alwaysShowDownloadsButton}
                      onChange={(v) => update({ alwaysShowDownloadsButton: v })}
                    />
                  </Row>
                  <Row
                    label="Show downloads when they start"
                    keywords="open downloads list automatically popover when a download starts"
                  >
                    <Toggle checked={s.autoOpenDownloads} onChange={(v) => update({ autoOpenDownloads: v })} />
                  </Row>
                  <Row
                    label="Downloads button opens"
                    keywords="open downloads sidebar button"
                  >
                    <select
                      aria-label="Downloads button opens"
                      value={s.downloadsClickMode}
                      onChange={(e) => update({ downloadsClickMode: e.target.value as DownloadsClickMode })}
                    >
                      <option value="popover">In a popover</option>
                      <option value="page">As a path</option>
                    </select>
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('appearance') && (
              <SettingsPage id="appearance" q={q.trim()}>
                <Group title="Light and dark" keywords="theme dark light auto system color mode">
                  <VisualRow
                    label="Appearance"
                    keywords={`Light, dark, or match ${isMac() ? 'the Mac' : systemName()}.`}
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
                  <ProfileTint
                    key={activeSpaceId}
                    space={activeSpace}
                    shared={spaces.length > 1}
                    colorway={s.colorway}
                    onColorway={(colorway) => void update({ colorway })}
                  />
                  <Row
                    label="Darken light pages in dark mode"
                    keywords="darken pages that stay light without a dark look"
                  >
                    <Toggle checked={s.forceDarkPages} onChange={(v) => update({ forceDarkPages: v })} />
                  </Row>
                </Group>

                <Group title="App icon" keywords="app icon dock taskbar chrome liquid alternative logo">
                  <VisualRow
                    label={isMac() ? 'Dock icon' : 'Window icon'}
                    info={
                      isMac()
                        ? 'Changes Cooper’s icon in the Dock while it’s running.'
                        : 'Changes Cooper’s window icon while it’s running.'
                    }
                    keywords="app icon dock taskbar chrome liquid alternative default logo"
                  >
                    <div className="visual-choices" role="radiogroup" aria-label="App icon">
                      {APP_ICON_CHOICES.map((opt) => {
                        const preview: Record<AppIcon, string> = {
                          default:
                            info?.channel === 'beta'
                              ? betaAppIcon
                              : info?.channel === 'dev'
                                ? devAppIcon
                                : stableAppIcon,
                          chrome: chromeAppIcon,
                          liquid: liquidAppIcon
                        }
                        return (
                          <button
                            key={opt.id}
                            role="radio"
                            aria-checked={s.appIcon === opt.id}
                            className="visual-choice"
                            onClick={() => update({ appIcon: opt.id })}
                          >
                            <span className="visual-thumb visual-thumb-icon" aria-hidden>
                              <img
                                className="visual-app-icon"
                                src={preview[opt.id]}
                                alt=""
                                draggable={false}
                              />
                            </span>
                            <span className="visual-label">{opt.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </VisualRow>
                </Group>

                <Group title="Window" keywords="card rounded corners edge to edge">
                  <VisualRow
                    label="Page style"
                    keywords="page as a card room rounded corners edge to edge"
                  >
                    <div className="visual-choices" role="radiogroup" aria-label="Page style">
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
                          onClick={(event) => update({ pageCard: opt.card }, event.detail > 0)}
                        >
                          <span className="visual-thumb" aria-hidden>
                            <ThumbDrawing scheme="current" flush={!opt.card} />
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </VisualRow>
                </Group>

                <Group title="Sidebar" keywords="paths spaces spacing count roomier taller rows high contrast text black white letters site icons favicons">
                  <Row
                    label="Use taller path rows"
                    keywords="roomier paths taller sidebar rows"
                  >
                    <Toggle checked={s.roomierPaths} onChange={(v) => update({ roomierPaths: v })} />
                  </Row>
                  <Row
                    label="Use high-contrast text"
                    keywords="black white path titles profile color"
                  >
                    <Toggle checked={s.highContrastText} onChange={(v) => update({ highContrastText: v })} />
                  </Row>
                  <Row label="Path icons" keywords="Paths show A letter or the site's icon.">
                    <div className="settings-segmented" role="radiogroup" aria-label="Path icons">
                      {(
                        [
                          { id: 'letters', label: 'Letters' },
                          { id: 'favicons', label: 'Site icons' }
                        ] as { id: PathIconMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.pathIcons === opt.id}
                          className="settings-seg-btn"
                          onClick={() => update({ pathIcons: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row
                    label="Spacing between spaces"
                    keywords="space separation room above below sidebar vertical spacing"
                  >
                    <select
                      aria-label="Spacing between spaces"
                      value={s.spaceSpacing}
                      onChange={(e) => update({ spaceSpacing: e.target.value as SpaceSpacingMode })}
                    >
                      <option value="compact">Compact</option>
                      <option value="comfortable">Comfortable</option>
                      <option value="spacious">Spacious</option>
                    </select>
                  </Row>
                  <Row
                    label="Show path counts on collapsed spaces"
                    keywords="show path count when collapsed spaces"
                  >
                    <Toggle checked={s.showSpaceCounts} onChange={(v) => update({ showSpaceCounts: v })} />
                  </Row>
                </Group>

                <Group title="Reader Mode" keywords="automatic articles websites reading appearance font typeface theme">
                  <Row
                    label="Reader style"
                    detail={`${s.readerStyle.font} · ${s.readerStyle.size}px · ${s.readerStyle.theme}. Change it from the reader’s Appearance menu.`}
                    info="Choose “Always use Reader Mode on this website” in the same menu to open a site’s articles in Reader Mode. Those sites are listed here."
                  />
                  {s.readerOrigins.map(origin => (
                    <Row key={origin} label={origin} badge="Always in Reader Mode" keywords="Automatically open articles in Reader Mode">
                      <button className="settings-btn" onClick={() => update({ readerOrigins: s.readerOrigins.filter(o => o !== origin) })}>
                        Remove
                      </button>
                    </Row>
                  ))}
                </Group>

                <Group title="Advanced" collapsible count={2} keywords="motion animations snappier reduce space switches">
                  <Row
                    label="Switch profiles faster"
                    keywords="snappier profile switches quicker slide transitions"
                  >
                    <Toggle checked={s.snappySpaces} onChange={(v) => update({ snappySpaces: v })} />
                  </Row>
                  <Row
                    label="Reduce animations"
                    keywords="less motion sidebar overlays edge slides"
                  >
                    <Toggle checked={s.reduceMotion} onChange={(v) => update({ reduceMotion: v })} />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('paths') && (
              <SettingsPage id="paths" q={q.trim()}>
                <Group title="Opening new paths" keywords="new path position top bottom folder space">
                  <Row
                    label="New path position"
                    keywords="new paths appear at sidebar folder"
                  >
                    <div className="settings-segmented" role="radiogroup" aria-label="New path position">
                      {(
                        [
                          { id: 'top', label: 'Top' },
                          { id: 'bottom', label: 'Bottom' }
                        ] as { id: NewPathPosition; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          role="radio"
                          aria-checked={s.newPathPosition === opt.id}
                          className="settings-seg-btn"
                          onClick={() => update({ newPathPosition: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row
                    label="Open new paths in the current folder"
                    keywords={`${modCombo('T')} start new paths inside the current folder`}
                  >
                    <Toggle
                      checked={s.newPathInActiveFolder}
                      onChange={(v) => update({ newPathInActiveFolder: v })}
                    />
                  </Row>
                  <Row
                    label="Open new paths in the current space"
                    keywords={`${modCombo('T')} opens in the current space.`}
                  >
                    <Toggle
                      checked={s.newPathInActiveSpace}
                      onChange={(v) => update({ newPathInActiveSpace: v })}
                    />
                  </Row>
                </Group>

                <Group title="Closing & clicks" keywords="close branch promote child middle click unload sidebar">
                  <Row
                    label="Closing a page with children"
                    keywords={`For ${modCombo('W')} and ×. ${altClickLabel()} does the opposite.`}
                    info={`Applies to ${modCombo('W')} and clicking ×. ${altClickLabel()} always does the opposite.`}
                  >
                    <select
                      aria-label="Closing a page with children"
                      value={s.defaultCloseMode}
                      onChange={(e) => update({ defaultCloseMode: e.target.value as 'page' | 'branch' })}
                    >
                      <option value="page">Promote oldest child</option>
                      <option value="branch">Close whole branch</option>
                    </select>
                  </Row>
                  <Row
                    label="Middle-click a sidebar row"
                    keywords="middle click page in paths list"
                  >
                    <select
                      aria-label="Middle-click a sidebar row"
                      value={s.middleClickRow}
                      onChange={(e) => update({ middleClickRow: e.target.value as MiddleClickRowMode })}
                    >
                      <option value="unload">Unload page</option>
                      <option value="close">Close page</option>
                      <option value="none">Do nothing</option>
                    </select>
                  </Row>
                </Group>

                <Group title="Folding" keywords="collapse fold today inactive accordion history space">
                  <Row
                    label="Auto-collapse paths"
                    keywords="By default, Cooper folds paths you haven’t used today."
                    info="“Not used today” folds paths you last used before midnight, leaving their top page visible. “Inactive paths” folds every path except the current one."
                  >
                    <select
                      aria-label="Auto-collapse paths"
                      value={s.autoFoldMode}
                      onChange={(e) => update({ autoFoldMode: e.target.value as AutoFoldMode })}
                    >
                      <option value="never">Never</option>
                      <option value="older">Not used today</option>
                      <option value="inactive">Inactive paths</option>
                    </select>
                  </Row>
                  <Row
                    label="Keep only one space open"
                    keywords="opening a space collapses the others"
                  >
                    <Toggle checked={s.singleOpenSpace} onChange={(v) => update({ singleOpenSpace: v })} />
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
                  <Row label="Search engine" keywords="search with where words that aren't an address go">
                    <select
                      aria-label="Search engine"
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
                    label="Show search suggestions"
                    keywords="suggestions from your search engine autocomplete"
                    info={`Cooper sends what you type to ${SEARCH_ENGINES[s.searchEngine].name} for suggestions before you press Return.`}
                  >
                    <Toggle checked={s.searchSuggestions} onChange={(v) => update({ searchSuggestions: v })} />
                  </Row>
                  <SiteShortcutsEditor
                    shortcuts={s.siteShortcuts}
                    onChange={(siteShortcuts) => update({ siteShortcuts })}
                  />
                </Group>

                <Group title="Links" keywords="branch cmd command click same site hint shift peek preview">
                  <Row
                    label={`${modClickLabel()} a link`}
                    keywords="Also applies to middle-clicks."
                    info={`What ${modClickLabel()}ing a link does. Also applies to middle-clicking links on a page.`}
                  >
                    <select
                      aria-label={`${modClickLabel()} a link`}
                      value={s.cmdClickLink}
                      onChange={(e) => update({ cmdClickLink: e.target.value as CmdClickLinkMode })}
                    >
                      <option value="background">Background branch</option>
                      <option value="foreground">Open and switch to it</option>
                      <option value="new-path">New Path</option>
                    </select>
                  </Row>
                  <Row
                    label="Links within a website"
                    keywords={s.sameSiteLinks === 'branch' ? 'Open links as child pages in your path.' : 'Open links within the current page.'}
                    info="Choose how same-site links open. Right-click a page in the sidebar to set an exception for its website."
                  >
                    <select
                      aria-label="Links within a website"
                      value={s.sameSiteLinks}
                      onChange={(e) => update({ sameSiteLinks: e.target.value as SameSiteLinksMode })}
                    >
                      <option value="branch">Add to path</option>
                      <option value="replace">Stay on same page</option>
                    </select>
                  </Row>
                  <Row
                    label="Shift-click to preview links"
                    keywords="shift click links to peek preview without leaving your path"
                    info={`Opens a floating preview over the current page without leaving your path. Press Esc to dismiss or ${modCombo('O')} to expand.`}
                  >
                    <Toggle checked={s.shiftClickPeek} onChange={(v) => update({ shiftClickPeek: v })} />
                  </Row>
                  <Row
                    label={`Show branch hint when holding ${primaryModLabel()}`}
                    keywords={`Mark where a ${modClickLabel()} will branch.`}
                    info={`Marks the current row and cursor when holding ${primaryModLabel()} over a link, so you can see where the new page will go.`}
                  >
                    <Toggle checked={s.showCmdHint} onChange={(v) => update({ showCmdHint: v })} />
                  </Row>
                </Group>

                <Group title="Website exceptions" collapsible count={Object.keys(s.linkExceptions).length}
                  keywords="links same site override default">
                  {!Object.keys(s.linkExceptions).length && (
                    <Row label="No website exceptions" info="Right-click a page in the sidebar and choose Links within this website." />
                  )}
                  {Object.entries(s.linkExceptions).sort(([a], [b]) => a.localeCompare(b)).map(([host, mode]) => (
                    <Row key={host} label={host}>
                      <select aria-label={`Links within ${host}`} value={mode} onChange={(e) => {
                        const next = { ...s.linkExceptions }
                        const value = e.target.value
                        if (value === 'branch' || value === 'replace') next[host] = value
                        else delete next[host]
                        void update({ linkExceptions: next })
                      }}>
                        <option value="">Use default</option>
                        <option value="branch">Add to path</option>
                        <option value="replace">Stay on same page</option>
                      </select>
                    </Row>
                  ))}
                </Group>

                <Group title="Pages" keywords="zoom scale font scroll position">
                  <Row
                    label="Default page zoom"
                    keywords="page zoom where every site starts"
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
                    keywords="Return to where you left off. Returns to where you left off when an unloaded page reloads."
                  >
                    <Toggle checked={s.restoreScroll} onChange={(v) => update({ restoreScroll: v })} />
                  </Row>
                </Group>

                <Group title="Video" keywords="floating video pip picture in picture fullscreen full screen esc escape">
                  <Row
                    label="Allow Picture-in-Picture"
                    keywords="play video in a floating window above other apps"
                    info={`Press ${shortcutHint('toggleFloatingVideo', s.shortcuts) || formatAccelerator(defaultAcceleratorFor('toggleFloatingVideo'))} to float a video or return it to its tab.`}
                  >
                    <Toggle checked={s.pictureInPicture} onChange={(v) => update({ pictureInPicture: v })} />
                  </Row>
                  {s.pictureInPicture && (
                    <Row
                      label={s.floatingVideoOverApps ? 'Float video when switching tabs or apps' : 'Float video when switching tabs'}
                      keywords="open picture in picture automatically playing video"
                    >
                      <Toggle checked={s.floatingVideo} onChange={(v) => update({ floatingVideo: v })} />
                    </Row>
                  )}
                  {s.pictureInPicture && (
                    <Row
                      label="Show over other apps"
                      keywords="hide floating video picture in picture when another app is active in front"
                      info="When off, the video hides while you use another app and comes back when you return to Cooper. It keeps playing."
                    >
                      <Toggle
                        checked={s.floatingVideoOverApps}
                        onChange={(v) => update({ floatingVideoOverApps: v })}
                      />
                    </Row>
                  )}
                  <Row
                    label="Press Esc twice to leave full screen"
                    keywords="stop escape exiting full screen by accident"
                  >
                    <Toggle checked={s.doubleEscFullscreen} onChange={(v) => update({ doubleEscFullscreen: v })} />
                  </Row>
                </Group>

                <Group
                  title="Sign-in sites"
                  keywords="sso login auth hosts detour oauth"
                >
                  <Row label="Use separate sign-in windows" keywords="For sites that have trouble signing in inside a tab.">
                    <Toggle checked={s.nativeSignIn} onChange={(v) => update({ nativeSignIn: v })} />
                  </Row>
                  <Block
                    label="Treat these sites as sign-in"
                    detail="One per line. Steps on these sites won’t add pages to your path."
                  >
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
                  count={2}
                  keywords="shift return alternate engine suggestion"
                >
                  <Row
                    label="Shift-Return search engine"
                    keywords="shift return searches with off"
                  >
                    <select
                      aria-label="Shift-Return search engine"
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
                    label="Return opens the first suggestion"
                    keywords="return takes the top suggestion"
                    info="Return goes to the place on top of the list, not a search for what you typed."
                  >
                    <Toggle
                      checked={s.returnTakesTopSuggestion}
                      onChange={(v) => update({ returnTakesTopSuggestion: v })}
                    />
                  </Row>
                </Group>
              </SettingsPage>
            )}

            {show('profiles') && (
              <SettingsPage id="profiles" q={q.trim()}>
                <p className="settings-hint settings-intro" hidden={searching}>
                  Each profile keeps its own spaces, folders and paths. Separate logins gives a profile its own
                  cookies, so you can stay signed in to different accounts.
                </p>
                {[...spaces]
                  .sort((a, b) => a.order - b.order)
                  .map((sp) => (
                    <Profile
                      key={sp.id}
                      space={sp}
                      active={sp.id === activeSpaceId}
                      allSpaces={spaces}
                      sections={sections.filter((sec) => sec.spaceId === sp.id)}
                      canDelete={spaces.length > 1}
                      colorway={s.colorway}
                      onSectionsChanged={refreshSections}
                    />
                  ))}
                <NewProfile />
                {activeSpaceId && <WorkspaceHistory key={activeSpaceId} profileId={activeSpaceId} />}
              </SettingsPage>
            )}

            {show('privacy') && (
              <SettingsPage id="privacy" q={q.trim()}>
                <PrivacySection
                  s={s}
                  spaces={spaces}
                  activeSpaceId={activeSpaceId}
                  stats={privacyStats}
                  updatingFilters={updatingFilters}
                  onUpdateFilters={async () => {
                    setUpdatingFilters(true)
                    try {
                      setPrivacyStats(await api.updateFilters())
                    } finally {
                      setUpdatingFilters(false)
                    }
                  }}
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
                  spaces={spaces}
                  sections={sections}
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
                  count={exts.length || undefined}
                  keywords="chrome web store unpacked local developer folder manifest reload bitwarden passwords add-ons"
                >
                  {exts.map((x) => (
                    <ListRow key={x.id} label={x.name} search={`${x.version} ${x.unpacked ? 'unpacked' : ''}`} tall>
                      <ExtIcon name={x.name} src={x.icon} />
                      <div className="settings-row-text">
                        <span className="settings-row-label">{x.name}</span>
                        <span className="settings-row-hint" data-error={x.error ? true : undefined}>
                          {x.error ?? [x.version, x.unpacked && 'Unpacked'].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                      <RowMenu label={`Options for ${x.name}`} busy={reloadingExtId === x.id}>
                        {(close) => (
                          <>
                            {x.unpacked && (
                              <>
                                {x.path && (
                                  <p className="settings-menu-meta settings-menu-path" title={x.path}>
                                    {x.path.replace(/^\/Users\/[^/]+/, '~')}
                                  </p>
                                )}
                                <button
                                  role="menuitem"
                                  className="settings-menu-item"
                                  onClick={async () => {
                                    close()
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
                                  <IconRefresh size={15} aria-hidden />
                                  Reload
                                </button>
                                <button
                                  role="menuitem"
                                  className="settings-menu-item"
                                  onClick={() => {
                                    close()
                                    void api.revealExtension(x.id)
                                  }}
                                >
                                  <IconFolderSolid size={15} aria-hidden />
                                  {isMac() ? 'Show in Finder' : 'Show in folder'}
                                </button>
                                <div className="settings-menu-sep" role="separator" />
                              </>
                            )}
                            <button
                              role="menuitem"
                              className="settings-menu-item"
                              data-danger
                              onClick={async () => {
                                close()
                                setExtError(null)
                                setExts(await api.removeExtension(x.id))
                              }}
                            >
                              <IconTrash size={15} aria-hidden />
                              Remove
                            </button>
                          </>
                        )}
                      </RowMenu>
                    </ListRow>
                  ))}
                  <AddRow
                    label="Get extensions from the Chrome Web Store"
                    icon={<IconExternalLink size={14} aria-hidden />}
                    onClick={() => api.openWebStore()}
                  />
                  <AddRow
                    label={loadingUnpacked ? 'Loading…' : 'Load unpacked…'}
                    icon={<IconFolderSolid size={14} aria-hidden />}
                    hint={extError ?? undefined}
                    hintError={!!extError}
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
                  />
                </Group>
              </SettingsPage>
            )}

            {show('developer') && (
              <SettingsPage id="developer" q={q.trim()}>
                <AgentSettings enabled={agentsEnabled} busy={agentBusy} run={manageAgents} notice={agentNotice}
                  confirmEdits={s.agentConfirmEdits}
                  onConfirmEdits={(v) => update({ agentConfirmEdits: v })}
                  shortcut={shortcutHint('stopAgent', s.shortcuts) || formatAccelerator(defaultAcceleratorFor('stopAgent'))} />
              </SettingsPage>
            )}
            {show('shortcuts') && (
              <SettingsPage id="shortcuts" q={q.trim()}>
                <Group title="Trackpad gestures" keywords="swipe back forward mouse wheel">
                  <Row
                    label="Two-finger swipe to go back and forward"
                    keywords="two finger swipe to navigate left right back forward"
                  >
                    <Toggle checked={s.swipeNavigation} onChange={(v) => update({ swipeNavigation: v })} />
                  </Row>
                  <Row
                    label="Swipe sidebar to switch profiles"
                    keywords="horizontal two finger swipe sidebar switch profiles"
                  >
                    <Toggle checked={s.swipeSpaces} onChange={(v) => update({ swipeSpaces: v })} />
                  </Row>
                </Group>
                {SHORTCUT_GROUPS_META.map((g, gi) => {
                  const isPalette = g.id === 'palette'
                  const all = SHORTCUT_DEFS.filter((d) => d.group === g.id)
                  // There are over a hundred palette commands and they start without a shortcut,
                  // so only the ones in use are listed, plus whichever match while adding one.
                  const inUse = (d: (typeof all)[number]) =>
                    !!resolveShortcut(d.id, s.shortcuts) || d.id in s.shortcuts || shortcutNotice?.id === d.id
                  const defs = !isPalette || searching ? all : all.filter(inUse)
                  const choices =
                    !isPalette || searching || commandQ === null
                      ? []
                      : all.filter((d) => !inUse(d) && matches(commandQ, d.label)).slice(0, COMMAND_CHOICES)
                  const shortcutRow = (def: (typeof all)[number]) => {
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
                              <IconRotateClockwise size={13} aria-hidden />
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
                  }
                  const isView = g.id === 'view'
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
                      {defs.map(shortcutRow)}
                      {isPalette && !searching && commandQ !== null && (
                        <div className="settings-row settings-list-row">
                          <span className="settings-list-letter" aria-hidden>
                            <IconSearch size={10} />
                          </span>
                          <input
                            className="settings-list-input"
                            autoFocus
                            value={commandQ}
                            placeholder="Find a command, then click its shortcut"
                            spellCheck={false}
                            aria-label="Find a command"
                            onChange={(e) => setCommandQ(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Escape') return
                              e.preventDefault()
                              e.stopPropagation()
                              setCommandQ(null)
                            }}
                          />
                          <button className="settings-btn" onClick={() => setCommandQ(null)}>
                            Done
                          </button>
                        </div>
                      )}
                      {choices.map(shortcutRow)}
                      {isPalette && !searching && commandQ === null && (
                        <AddRow
                          label="Add a shortcut to a command"
                          icon={<IconPlus size={14} aria-hidden />}
                          onClick={() => setCommandQ('')}
                        />
                      )}
                      {isView && (
                        <Row label="Switch profile" detail="Fixed to Control + number">
                          <kbd className="settings-kbd">{isMac() ? '⌃1–9' : 'Ctrl+1–9'}</kbd>
                        </Row>
                      )}
                      {isView && customCount > 0 && (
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

            {show('whatsnew') && (
              <SettingsPage id="whatsnew" q={q.trim()}>
                {(searching || allReleases ? CHANGELOG : CHANGELOG.slice(0, RECENT_RELEASES)).map((entry) => (
                  <Release key={entry.version} entry={entry} current={info?.version === entry.version} />
                ))}
                {!searching && !allReleases && CHANGELOG.length > RECENT_RELEASES && (
                  <div>
                    <button className="settings-btn" onClick={() => setAllReleases(true)}>
                      Show {CHANGELOG.length - RECENT_RELEASES} older
                    </button>
                  </div>
                )}
              </SettingsPage>
            )}

            {show('about') && (
              <SettingsPage id="about" q={q.trim()}>
                <AboutMasthead info={info} updateState={updateState} />
                <div className="settings-group">
                  <div className="settings-group-rows">
                    <Row
                      label="Install updates automatically"
                      keywords="automatic updates"
                      hint={updateState?.manualDownload ? 'This installation requires a manual update.' : undefined}
                      info="Updates download in the background and install when you quit Cooper."
                    >
                      <Toggle checked={s.automaticUpdates} onChange={(v) => update({ automaticUpdates: v })} />
                    </Row>
                    <Row label="Welcome guide" keywords="Revisit the quick start, browser import, and shortcuts.">
                      <button className="settings-btn" onClick={() => void api.openWelcome('welcome')}>
                        Show…
                      </button>
                    </Row>
                  </div>
                </div>
                <Group title="Data & storage" keywords="sqlite database folder stats">
                  {info && (
                    <Row
                      label="Saved library"
                      detail={`${info.counts.spaces} ${info.counts.spaces === 1 ? 'profile' : 'profiles'} · ${info.counts.sections} ${info.counts.sections === 1 ? 'space' : 'spaces'} · ${info.counts.folders} ${info.counts.folders === 1 ? 'folder' : 'folders'} · ${info.counts.paths} ${info.counts.paths === 1 ? 'path' : 'paths'} · ${info.counts.nodes} ${info.counts.nodes === 1 ? 'page' : 'pages'}`}
                    />
                  )}
                  <Row
                    label="Local data folder"
                    keywords={`Everything is stored on this ${deviceNoun()}.`}
                    info={`Paths, folders, settings and extensions are stored locally on this ${deviceNoun()}.`}
                  >
                    <button className="settings-btn" onClick={() => api.openDataFolder()}>
                      Open folder
                    </button>
                  </Row>
                </Group>
                <AboutFeedback info={info} mailtoHandler={s.mailtoHandler} />
                <AboutCredits />
              </SettingsPage>
            )}

            {searching && <p className="settings-empty">No settings match “{q.trim()}”.</p>}
          </div>
          </GoTo.Provider>
        </section>
        </div>
      </m.main>
    </LazyMotion>
  )
}

/** One profile in Settings: its name, color, logins and spaces, as one group. */
function Profile({
  space,
  active,
  allSpaces,
  sections,
  canDelete,
  colorway,
  onSectionsChanged
}: {
  space: Space
  active: boolean
  allSpaces: Space[]
  sections: SectionSummary[]
  canDelete: boolean
  colorway: Colorway
  onSectionsChanged: () => Promise<void>
}) {
  // Its name (or "profile" / one of its space names) keeps the whole profile card visible.
  const spaceNames = sections.map((sec) => sec.name).join(' ')
  const undo = useUndoRows()
  // Spaces listed when New space was pressed; the one that isn't among them gets its name selected.
  const known = useRef<Set<string> | null>(null)
  const added = known.current && sections.find((sec) => !known.current?.has(sec.id))
  useEffect(() => {
    if (added) known.current = null
  }, [added])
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
      <div className="settings-group-rows profile-group" data-title={active ? 'Current profile' : undefined}>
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
            <IconTrash size={14} aria-hidden />
          </button>
        </div>
        <SpaceColor space={space} label="Color" colorway={colorway} />
        <Row label="Separate cookies and logins">
          <Toggle checked={space.isolated} onChange={(v) => api.setSpaceIsolated(space.id, v)} />
        </Row>
        <Row
          label="Spaces"
          badge={sections.length ? String(sections.length) : undefined}
          keywords={`section new space ungroup move ${spaceNames}`}
        >
          <button
            className="settings-btn"
            onClick={async () => {
              known.current = new Set(sections.map((sec) => sec.id))
              await api.createSection({ spaceId: space.id, stay: true })
              await onSectionsChanged()
            }}
          >
            New space
          </button>
        </Row>
        {undo.merge(
          sections,
          (sec) => sec.id,
          (sec) => (
            <ProfileSpaceItem
              key={sec.id}
              section={sec}
              allSpaces={allSpaces}
              isNew={sec === added}
              onRemove={(message, run, focus) => {
                undo.add(sections.map((x) => x.id), {
                  id: sec.id,
                  message,
                  focus,
                  search: `Spaces ${sec.name}`,
                  undo: async () => {
                    const done = await api.undoSection(sec.id)
                    await onSectionsChanged()
                    return done
                  }
                })
                void run().then(onSectionsChanged)
              }}
            />
          )
        )}
        {sections.length === 0 && undo.empty && (
          <ListRow label="No spaces" search="Spaces" sub>
            <span className="settings-list-note">No spaces. Paths in this profile sit at the top level.</span>
          </ListRow>
        )}
      </div>
    </Search.Provider>
  )
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function ProfileSpaceItem({
  section,
  allSpaces,
  isNew,
  onRemove
}: {
  section: SectionSummary
  allSpaces: Space[]
  /** Just made here: start by naming it. */
  isNew: boolean
  /** Runs an action that takes this row away, leaving `message` and Undo in its place. */
  onRemove: (message: string, run: () => Promise<void>, focus: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(section.name)
  useEffect(() => setName(section.name), [section.name])
  useEffect(() => {
    if (isNew) input.current?.select()
  }, [isNew])
  const commit = () => {
    const trimmed = name.trim()
    if (trimmed && trimmed !== section.name) void api.renameSection(section.id, trimmed)
    else setName(section.name)
  }
  const counts = [
    section.folderCount > 0 && plural(section.folderCount, 'folder'),
    section.pathCount > 0 && plural(section.pathCount, 'path')
  ].filter((x) => x !== false)
  const others = allSpaces.filter((sp) => sp.id !== section.spaceId).sort((a, b) => a.order - b.order)

  return (
    <ListRow label={section.name} search="Spaces" sub>
      <span className="settings-list-lead" aria-hidden>
        <IconStack size={15} />
      </span>
      <input
        ref={input}
        className="settings-list-name"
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
      <span className="settings-list-meta">{counts.join(', ') || 'Empty'}</span>
      <RowMenu label={`Options for ${section.name}`}>
        {(close) => (
          <>
            <button
              role="menuitem"
              className="settings-menu-item"
              onClick={() => {
                close()
                requestAnimationFrame(() => input.current?.select())
              }}
            >
              <IconPencil size={14} aria-hidden />
              Rename
            </button>
            {others.map((sp) => (
              <button
                key={sp.id}
                role="menuitem"
                className="settings-menu-item"
                onClick={(e) => {
                  close()
                  onRemove(`${section.name} moved to ${sp.name}`, () => api.moveSection(section.id, sp.id), e.detail === 0)
                }}
              >
                <IconArrowRight size={14} aria-hidden />
                <span className="settings-menu-text">Move to {sp.name}</span>
              </button>
            ))}
            {counts.length > 0 && (
              <button
                role="menuitem"
                className="settings-menu-item"
                onClick={(e) => {
                  close()
                  const one = section.folderCount + section.pathCount === 1
                  onRemove(
                    `${section.name} ungrouped. Its ${counts.join(' and ')} ${one ? 'stays' : 'stay'}.`,
                    () => api.ungroupSection(section.id),
                    e.detail === 0
                  )
                }}
              >
                <IconRemoveFromSpace size={14} aria-hidden />
                Ungroup, keep paths
              </button>
            )}
            <div className="settings-menu-sep" />
            <button
              role="menuitem"
              className="settings-menu-item"
              data-danger
              onClick={(e) => {
                close()
                onRemove(
                  `${section.name} deleted${section.pathCount ? ` with its ${plural(section.pathCount, 'path')}` : ''}`,
                  () => api.deleteSection(section.id),
                  e.detail === 0
                )
              }}
            >
              <IconTrash size={14} aria-hidden />
              Delete space
            </button>
          </>
        )}
      </RowMenu>
    </ListRow>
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
            <IconChevronRight className="settings-crumb-sep" size={11} aria-hidden />
            <span>{group}</span>
          </>
        )}
        <IconArrowRight className="settings-crumb-go" size={12} aria-hidden />
      </button>
    </h2>
  )
}

function WorkspaceHistory({ profileId }: { profileId: string }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof api.workspaceHistory>>>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const run = useCallback(async (action: Parameters<typeof api.workspaceHistory>[1], id?: string) => {
    setBusy(true)
    setError(false)
    try {
      setItems(await api.workspaceHistory(profileId, action, id))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }, [profileId])
  useEffect(() => {
    void run('list')
    return api.onCommand(c => {
      if (c.type === 'workspace-history-changed') void run('list')
    })
  }, [run])
  return (
    <Group title="Workspace History" keywords="restore recover checkpoint backup archive undo">
      <Row label="Save a checkpoint" hint="Keep a local copy of this profile’s organization and full page addresses. Cooper keeps the latest 30 made by agents. Clearing history removes checkpoints and archived Spaces.">
        <button className="settings-btn" disabled={busy} onClick={() => void run('save')}>Save</button>
      </Row>
      {items.map(item => (
        <Row key={item.id} label={item.archiveName ? 'Archived Space · ' + item.archiveName : new Date(item.createdAt).toLocaleString()} hint={item.tabs === 1 ? '1 tab' : item.tabs + ' tabs'}>
          <div className="settings-inline">
            {item.undoable && <button className="settings-btn" disabled={busy} onClick={() => void run('undo', item.id)}>Undo</button>}
            <button className="settings-btn" disabled={busy} onClick={() => void run('restore', item.id)}>
              {item.archiveName ? 'Restore Space' : 'Restore copy'}
            </button>
            <button className="settings-btn" disabled={busy} onClick={() => void run('delete', item.id)}>Delete</button>
          </div>
        </Row>
      ))}
      {error && <div role="alert">Could not update workspace history. If the workspace changed, restore a copy instead.</div>}
    </Group>
  )
}

function AgentSettings({ enabled, busy, run, notice, confirmEdits, onConfirmEdits, shortcut }: {
  enabled: boolean
  busy: boolean
  run: (action: Parameters<typeof api.agentAccess>[0]) => Promise<void>
  notice: string
  confirmEdits: boolean
  onConfirmEdits: (value: boolean) => void
  shortcut: string
}) {
  const { show, q } = useMatch('agent access mcp cli codex claude code opencode antigravity terminal automation browser connect disconnect confirm undo emergency stop manual setup')
  const page = useContext(PageOf)
  const [stopped, setStopped] = useState('')
  // Only a click unfolds the details. Settings opening with access already on shows them at once.
  const [clicked, setClicked] = useState(false)
  if (!show) return null
  async function toggle(on: boolean) {
    setClicked(true)
    setStopped('')
    const sessions = on ? [] : await api.agentSessions().catch(() => [])
    await run(on ? 'enable' : 'disable')
    setStopped(stoppedNote(sessions))
  }
  return (
    <div className="settings-group" data-title="Agent Access">
      {q && page && <Crumb page={page} group="Agent Access" />}
      <div className="agent-manager">
        <div className="settings-group">
          <div className="settings-group-rows">
            <div className="settings-row">
              <div className="settings-row-text">
                <span className="settings-row-label">Agent Access</span>
                <span className="settings-row-hint">Let local agents organize your workspace and browse in isolated tabs.</span>
              </div>
              <Toggle label="Agent Access" checked={enabled} disabled={busy} onChange={v => void toggle(v)} />
            </div>
          </div>
          <div role="status" className="agent-status-live">{notice || (!enabled && stopped)}</div>
        </div>
        <Reveal show={enabled} instant={!clicked}>
          <div className="agent-details">
            <AgentManager busy={busy} />
            <div className="settings-group-rows">
              <div className="settings-row">
                <div className="settings-row-text">
                  <span className="settings-row-label">Ask before applying workspace edits</span>
                  <span className="settings-row-hint">When off, edits apply right away with one-click Undo.</span>
                </div>
                <Toggle label="Ask before applying workspace edits" checked={confirmEdits} onChange={onConfirmEdits} />
              </div>
            </div>
            <p>Press {shortcut} anytime to stop all agents and turn this off.</p>
          </div>
        </Reveal>
      </div>
    </div>
  )
}

function Group({
  title,
  hint,
  keywords,
  collapsible,
  untitled,
  count,
  children
}: {
  title: string
  hint?: string
  /** Extra words a search should find this group by. */
  keywords?: string
  collapsible?: boolean
  /** The title is only for search and links: its one row already says it. */
  untitled?: boolean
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
        ) : untitled ? null : collapsible ? (
          <button
            className="settings-group-toggle"
            aria-expanded={open}
            onClick={() => setExpanded((o) => !o)}
          >
            <IconChevronDown className="chev" data-open={open || undefined} size={13} aria-hidden />
            <span className="settings-group-title">{title}</span>
            {count !== undefined && <span className="settings-group-count">{count}</span>}
          </button>
        ) : (
          <h2 className="settings-group-title">
            {title}
            {count !== undefined && <span className="settings-group-count">{count}</span>}
          </h2>
        )}
        <Reveal show={open} gap={8} instant={searchChanged} className="settings-group-body">
          <div className="settings-group-rows">{children}</div>
          {hint && <p className="settings-hint">{hint}</p>}
        </Reveal>
      </div>
    </Search.Provider>
  )
}

const CHANGELOG_ICONS: Record<ChangelogIcon, typeof IconSettings | typeof IconAgentWink> = {
  sparkles: IconSparkles,
  folder: IconFolderSolid,
  lock: IconLock,
  shield: IconShield,
  bolt: IconBolt,
  pip: IconPictureInPicture,
  click: IconClick,
  window: IconAppWindow,
  profile: IconUser,
  command: IconCommand,
  agent: IconAgentWink
}

const releaseDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** One version in What's New: its highlights, then its smaller fixes folded away. */
function Release({ entry, current }: { entry: ChangelogEntry; current: boolean }) {
  const title = `Cooper ${entry.version}`
  const m = useMatch(title, 'release notes changelog version updates new features')
  const page = useContext(PageOf)
  const date = releaseDate.format(new Date(entry.date + 'T00:00:00Z'))
  return (
    <Search.Provider value={{ q: m.q, hit: m.hit }}>
      <div className="settings-group release" data-title={title}>
        {m.q && page ? (
          <Crumb page={page} group={title} />
        ) : (
          <h2 className="settings-group-title release-head">
            <span>{title}</span>
            <span className="release-date">{date}</span>
            {current && <span className="settings-badge">Current version</span>}
          </h2>
        )}
        <div className="settings-group-body">
          <div className="settings-group-rows">
            {entry.highlights.map((h) => (
              <Highlight key={h.title} h={h} />
            ))}
            {!!entry.fixes?.length && <Fixes fixes={entry.fixes} />}
          </div>
        </div>
      </div>
    </Search.Provider>
  )
}

function Highlight({ h }: { h: ChangelogHighlight }) {
  const goTo = useContext(GoTo)
  if (!useMatch(h.title, h.body).show) return null
  const Icon = CHANGELOG_ICONS[h.icon ?? 'sparkles']
  const link = h.link
  return (
    <div className="settings-row release-highlight">
      <span className="release-icon" aria-hidden>
        <Icon size={16} />
      </span>
      <div className="settings-row-text">
        <span className="settings-row-label">{h.title}</span>
        {h.body && <span className="release-body">{h.body}</span>}
      </div>
      {link && (
        <button
          className="settings-btn"
          onClick={() =>
            link.row
              ? void api.openSettings(link.section, { group: link.group ?? '', row: link.row })
              : goTo(link.section, link.group)
          }
        >
          Show
        </button>
      )}
    </div>
  )
}

/** "Fixes & tweaks": closed by default, open under a search that finds one. */
function Fixes({ fixes }: { fixes: string[] }) {
  const m = useMatch('Fixes & tweaks', 'bug fixes improvements', ...fixes)
  const [expanded, setExpanded] = useState(false)
  if (!m.show) return null
  const shown = m.q && !m.hit ? fixes.filter((f) => matches(m.q, f)) : fixes
  const open = !!m.q || expanded
  return (
    <div className="settings-row-block release-fixes">
      <button className="release-fixes-toggle" aria-expanded={open} onClick={() => setExpanded((o) => !o)}>
        <IconChevronDown className="chev" data-open={open || undefined} size={13} aria-hidden />
        <span>Fixes & tweaks</span>
        <span className="settings-group-count">{fixes.length}</span>
      </button>
      <Reveal show={open} instant={!!m.q}>
        <ul className="release-fixes-list">
          {shown.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </Reveal>
    </div>
  )
}

/** A full-width row (a text box); found by its label. */
function Block({ label, detail, children }: { label: string; detail: string; children: React.ReactNode }) {
  if (!useMatch(label, detail).show) return null
  return (
    <div className="settings-row-block" data-labelled>
      <div className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        <span className="settings-row-detail">{detail}</span>
      </div>
      {children}
    </div>
  )
}

function NewProfile() {
  if (!useMatch('new profile add create').show) return null
  return (
    <div>
      <button className="settings-btn settings-btn-icon" onClick={() => api.createSpace(true)}>
        <IconPlus size={13} aria-hidden />
        New profile
      </button>
    </div>
  )
}

const isPresetColor = (space: Space) =>
  space.vivid === 1 && (SPACE_HUES as readonly number[]).includes(Math.round(space.hue))

/** A profile's color: the presets, or a custom one from the color field. */
function SpaceColor({
  space,
  label,
  keywords,
  info,
  colorway
}: {
  space: Space
  label: string
  keywords?: string
  info?: string
  colorway: Colorway
}) {
  const preset = isPresetColor(space)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <Row label={label} keywords={keywords} info={info}>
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
  const painted = colorwayTint(hue, colorway, vivid)
  const contrast = sidebarTextContrast(painted.hue, painted.tint, dark, colorway)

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

/**
 * How strongly profiles tint Cooper, and, where the tint shows, the active
 * profile's own color. Graphite and Mono ignore that color, so the sliders fold away.
 */
function ProfileTint({
  space,
  shared,
  colorway,
  onColorway
}: {
  space: Space | undefined
  /** There are other profiles, so say whose color this is. */
  shared: boolean
  colorway: Colorway
  onColorway: (colorway: Colorway) => void
}) {
  const [hue, setHue] = useState(Math.round(space?.hue ?? GRAPHITE_HUE))
  const [vivid, setVivid] = useState(space?.vivid ?? 1)
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)
  const dragging = useRef(false)
  // The tracks keep their strength while they fold away for Graphite and Mono.
  const strength = useRef(COLORWAY_TINT.soft)
  if (colorwayUsesHue(colorway)) strength.current = COLORWAY_TINT[colorway]

  const flush = () => {
    if (!pending.current) return
    clearTimeout(pending.current.timer)
    pending.current.save()
    pending.current = null
  }
  // This window follows every move; re-tinting all the others waits for a pause.
  const change = (h: number, v: number) => {
    if (!space) return
    setHue(h)
    setVivid(v)
    paintRoot(h, colorway, v)
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { timer: setTimeout(flush, 40), save: () => void api.setSpaceColor(space.id, h, v) }
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => flushRef.current(), [])
  // Changed somewhere else, like Profiles & Spaces.
  useEffect(() => {
    if (!space || dragging.current || pending.current) return
    setHue(Math.round(space.hue))
    setVivid(space.vivid)
  }, [space?.hue, space?.vivid])

  // Paler on Soft, but never so pale the hues can't be told apart.
  const chroma = 0.13 * (0.45 + 0.55 * strength.current)
  const thumb = oklchToHex(0.72, chroma * vivid, hue)
  const hold = (held: boolean) => {
    dragging.current = held
    if (!held) flush()
  }

  return (
    <VisualRow
      label="Profile tint"
      keywords={`colorway strength profile color tint cool gray mono monochrome black white pure oled hue vividness ${space?.name ?? ''}`}
    >
      <div className="visual-choices" role="radiogroup" aria-label="Profile tint">
        {COLORWAY_CHOICES.map((opt) => (
          <button
            key={opt.id}
            role="radio"
            aria-checked={colorway === opt.id}
            className="visual-choice"
            onClick={() => {
              flush()
              onColorway(opt.id)
            }}
          >
            <span className="visual-thumb" aria-hidden>
              <ThumbDrawing scheme="current" colorway={opt.id} {...colorwayTint(hue, opt.id, vivid)} />
            </span>
            <span className="visual-label">{opt.label}</span>
          </button>
        ))}
      </div>
      <Reveal show={!!space && colorwayUsesHue(colorway)} gap={12}>
        <div className="tint-sliders">
          <span className="tint-label">Color</span>
          <TintTrack
            label="Color"
            at={hue / 359}
            ticks={SPACE_HUES.map((h) => h / 359)}
            color={(x) => oklchToHex(0.72, chroma, x * 359)}
            thumb={thumb}
            value={{ now: hue, min: 0, max: 359, text: hueName(hue) }}
            onMove={(x) => change(snapHue(x * 359), vivid)}
            onStep={(by) => change((hue + by + 360) % 360, vivid)}
            onHold={hold}
          />
          <span className="tint-value">{hueName(hue)}</span>
          <span className="tint-label">Strength</span>
          <TintTrack
            label="Strength"
            at={(vivid - SPACE_VIVID_MIN) / (SPACE_VIVID_MAX - SPACE_VIVID_MIN)}
            ticks={[(1 - SPACE_VIVID_MIN) / (SPACE_VIVID_MAX - SPACE_VIVID_MIN)]}
            color={(x) => oklchToHex(0.72, chroma * (SPACE_VIVID_MIN + x * (SPACE_VIVID_MAX - SPACE_VIVID_MIN)), hue)}
            thumb={thumb}
            value={{
              now: Math.round(vivid * 100),
              min: SPACE_VIVID_MIN * 100,
              max: SPACE_VIVID_MAX * 100,
              text: `${Math.round(vivid * 100)}%`
            }}
            onMove={(x) => {
              const v = clampVivid(SPACE_VIVID_MIN + x * (SPACE_VIVID_MAX - SPACE_VIVID_MIN))
              change(hue, Math.abs(v - 1) < 0.025 ? 1 : v)
            }}
            onStep={(by) => change(hue, clampVivid(vivid + by * 0.01))}
            onHold={hold}
          />
          <span className="tint-value">{Math.round(vivid * 100)}%</span>
          <div className="tint-foot">
            {shared && space && (
              <span className="tint-note">
                Only for <b>{space.name}</b>. Each profile keeps its own.
              </span>
            )}
            <button className="color-pop-link" disabled={vivid === 1} onClick={() => change(hue, 1)}>
              Reset strength
            </button>
          </div>
        </div>
      </Reveal>
    </VisualRow>
  )
}

const clampVivid = (v: number) => +Math.min(SPACE_VIVID_MAX, Math.max(SPACE_VIVID_MIN, v)).toFixed(2)

/** A slider drawn in the colors it picks. Positions run 0 to 1. */
function TintTrack({
  label,
  at,
  ticks,
  color,
  thumb,
  value,
  onMove,
  onStep,
  onHold
}: {
  label: string
  at: number
  /** Where it catches. */
  ticks: number[]
  color: (x: number) => string
  thumb: string
  value: { now: number; min: number; max: number; text: string }
  onMove: (x: number) => void
  onStep: (by: number) => void
  onHold: (held: boolean) => void
}) {
  const run = useRef<HTMLDivElement>(null)
  const move = (e: React.PointerEvent) => {
    const r = run.current!.getBoundingClientRect()
    onMove(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  // Stops line up with the thumb's run, which is inset by half the track's height.
  const stops = Array.from({ length: 37 }, (_, i) => `${color(i / 36)} calc(11px + (100% - 22px) * ${i / 36})`)
  return (
    <div
      className="tint-track"
      style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }}
      tabIndex={0}
      role="slider"
      aria-label={label}
      aria-valuemin={value.min}
      aria-valuemax={value.max}
      aria-valuenow={value.now}
      aria-valuetext={value.text}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onHold(true)
        move(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
      }}
      onLostPointerCapture={() => onHold(false)}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
        if (!by) return
        e.preventDefault()
        onStep(by * (e.shiftKey ? 10 : 1))
      }}
    >
      <div ref={run} className="tint-run">
        {ticks.map((x) => (
          <i key={x} className="tint-tick" style={{ left: `${x * 100}%` }} />
        ))}
        <span className="tint-thumb" style={{ left: `${at * 100}%`, background: thumb }} />
      </div>
    </div>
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
        <IconMinus size={12} aria-hidden />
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
        <IconPlus size={12} aria-hidden />
      </button>
    </div>
  )
}

/** Site shortcuts ("yt cats" → YouTube): a row each, added and edited in place. */
function SiteShortcutsEditor({
  shortcuts,
  onChange
}: {
  shortcuts: SiteShortcut[]
  onChange: (next: SiteShortcut[]) => Promise<unknown>
}) {
  /** The keyword being edited, '' for a new shortcut, null for neither. */
  const [draft, setDraft] = useState<string | null>(null)
  const undo = useUndoRows()
  const latest = useRef(shortcuts)
  latest.current = shortcuts

  const save = (was: string, next: SiteShortcut) => {
    void onChange(was ? shortcuts.map((x) => (x.keyword === was ? next : x)) : [...shortcuts, next])
    setDraft(null)
  }
  const form = (sc?: SiteShortcut) => (
    <ShortcutForm
      key={sc?.keyword ?? ''}
      initial={sc}
      others={shortcuts.filter((x) => x !== sc)}
      onSave={(next) => save(sc?.keyword ?? '', next)}
      onCancel={() => setDraft(null)}
    />
  )

  return (
    <>
      <Row
        label="Site shortcuts"
        badge={shortcuts.length ? String(shortcuts.length) : undefined}
        keywords={`keyword search ${shortcuts.map((x) => `${x.keyword} ${x.name}`).join(' ')}`}
        info="Type a shortcut before a search, like “yt cats” for YouTube."
      >
        <button className="settings-btn" disabled={draft === ''} onClick={() => setDraft('')}>
          Add
        </button>
      </Row>
      {undo.merge(
        shortcuts,
        (sc) => sc.keyword,
        (sc) =>
          draft === sc.keyword ? (
            form(sc)
          ) : (
            <ListRow key={sc.keyword} label={sc.name} search={`Site shortcuts ${sc.keyword}`} sub>
              <span className="settings-list-key">
                <kbd className="settings-kbd">{sc.keyword}</kbd>
              </span>
              <span className="settings-list-title">{sc.name}</span>
              <span className="settings-list-meta" title={sc.url}>
                {displayOrigin(sc.url).replace(/^www\./, '')}
              </span>
              <RowMenu label={`Options for ${sc.name}`}>
                {(close) => (
                  <>
                    <button
                      role="menuitem"
                      className="settings-menu-item"
                      onClick={() => {
                        close()
                        setDraft(sc.keyword)
                      }}
                    >
                      <IconPencil size={14} aria-hidden />
                      Edit
                    </button>
                    <div className="settings-menu-sep" />
                    <button
                      role="menuitem"
                      className="settings-menu-item"
                      data-danger
                      onClick={(e) => {
                        close()
                        const at = shortcuts.indexOf(sc)
                        undo.add(shortcuts.map((x) => x.keyword), {
                          id: sc.keyword,
                          message: `${sc.name} removed`,
                          focus: e.detail === 0,
                          search: `Site shortcuts ${sc.keyword} ${sc.name}`,
                          undo: async () => {
                            const now = latest.current
                            if (now.some((x) => x.keyword === sc.keyword)) return false
                            await onChange([...now.slice(0, at), sc, ...now.slice(at)])
                            return true
                          }
                        })
                        void onChange(shortcuts.filter((x) => x !== sc))
                      }}
                    >
                      <IconTrash size={14} aria-hidden />
                      Remove
                    </button>
                  </>
                )}
              </RowMenu>
            </ListRow>
          )
      )}
      {draft === '' && form()}
    </>
  )
}

function ShortcutForm({
  initial,
  others,
  onSave,
  onCancel
}: {
  initial?: SiteShortcut
  others: SiteShortcut[]
  onSave: (next: SiteShortcut) => void
  onCancel: () => void
}) {
  const [kw, setKw] = useState(initial?.keyword ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const keyword = kw.trim().toLowerCase().replace(/\s+/g, '')
  const cleanUrl = url.trim()
  const taken = others.find((x) => x.keyword === keyword)
  const ready = !!keyword && !!cleanUrl && !taken

  return (
    <form
      className="settings-row settings-list-row settings-list-form"
      data-sub
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        const nextUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`
        onSave({ keyword, name: name.trim() || keyword, url: nextUrl })
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }}
    >
      <input
        className="shortcut-input shortcut-kw"
        autoFocus
        placeholder="yt"
        value={kw}
        spellCheck={false}
        aria-label="Shortcut keyword"
        aria-invalid={!!taken}
        onChange={(e) => setKw(e.target.value)}
      />
      <input
        className="shortcut-input shortcut-name"
        placeholder="YouTube"
        value={name}
        spellCheck={false}
        aria-label="Site name"
        onChange={(e) => setName(e.target.value)}
      />
      <input
        className="shortcut-input shortcut-url"
        placeholder="Search URL, with %s for the search"
        value={url}
        spellCheck={false}
        aria-label="Search URL"
        onChange={(e) => setUrl(e.target.value)}
      />
      <button type="submit" className="settings-btn" disabled={!ready}>
        Save
      </button>
      <button type="button" className="icon-btn" aria-label="Cancel" onClick={onCancel}>
        <IconX size={13} aria-hidden />
      </button>
      {taken && (
        <span className="settings-row-hint" data-error role="status">
          “{keyword}” already searches {taken.name}
        </span>
      )}
    </form>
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
  updatingFilters,
  onUpdateFilters,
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
  updatingFilters: boolean
  onUpdateFilters: () => Promise<void>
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

  const filters = stats?.filters
  const busy = updatingFilters || filters?.updating
  const lastUpdate = filters?.updated
    ? `Lists updated ${new Date(filters.updated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'Waiting for the first update'
  const filtersFailed = !!(s.adBlock && filters?.failed && !busy)
  const blocked = stats?.blockedRequests ?? 0
  const blockHint = !s.adBlock
    ? undefined
    : filtersFailed
      ? 'Couldn’t update filter lists. Cooper will retry.'
      : blocked > 0
        ? `${blocked.toLocaleString()} ${blocked === 1 ? 'request' : 'requests'} blocked`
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
        keywords="adblock ads trackers ghostery filter lists update allowlist whitelist exceptions custom rules"
      >
        <Row
          label="Block ads and trackers"
          hint={blockHint}
          hintError={filtersFailed}
        >
          <div className="settings-inline">
            {s.adBlock && (
              <RowMenu label="Filter list options" busy={!!busy}>
                {(close) => (
                  <>
                    <p className="settings-menu-meta">{busy ? 'Updating filter lists…' : lastUpdate}</p>
                    <button
                      role="menuitem"
                      className="settings-menu-item"
                      disabled={busy}
                      onClick={() => {
                        close()
                        void onUpdateFilters()
                      }}
                    >
                      <IconRefresh size={15} aria-hidden />
                      Update filter lists
                    </button>
                  </>
                )}
              </RowMenu>
            )}
            <Toggle
              checked={s.adBlock}
              onChange={async (v) => {
                await onUpdate({ adBlock: v })
                await onRefreshStats()
              }}
            />
          </div>
        </Row>
        <Reveal show={s.adBlock} gap={2} className="settings-reveal-rows">
          <AllowedSites
            sites={s.adBlockAllowlist}
            onChange={(adBlockAllowlist) => void onUpdate({ adBlockAllowlist })}
          />
          <CustomRules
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
          label="Block third-party cookies"
          keywords="stop trackers following you between sites block cookies from other sites"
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
          keywords="remove tracking codes gclid fbclid utm links open copy"
        >
          <Toggle
            checked={s.stripTrackingParams}
            onChange={(v) => void onUpdate({ stripTrackingParams: v })}
          />
        </Row>
        <Row
          label="Tell sites not to sell or share your data"
          keywords="Ask sites not to track you."
          info="Sends the Global Privacy Control (Sec-GPC) and Do Not Track signals to websites."
        >
          <Toggle
            checked={s.globalPrivacyControl}
            onChange={(v) => void onUpdate({ globalPrivacyControl: v })}
          />
        </Row>
        <Row
          label="Trim cross-site referrers"
          keywords="Share only the domain with other sites."
          info="Shares only the site’s domain—not the full page address—when you follow a link to another site."
        >
          <Toggle checked={s.trimReferrer} onChange={(v) => void onUpdate({ trimReferrer: v })} />
        </Row>
        <Row
          label="Try HTTPS first"
          badge={httpsBadge}
          keywords="Use the secure version of sites."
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
          label="Allow notification requests"
          keywords="let sites ask to send notifications"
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
          onRestore={async (gone) => {
            // A choice made since then wins over the forgotten one.
            const now = (await api.getSettings()).sitePermissions
            const sitePermissions = { ...now }
            for (const [origin, kinds] of Object.entries(gone)) sitePermissions[origin] = { ...kinds, ...now[origin] }
            await onUpdate({ sitePermissions })
          }}
        />
      </Group>

      <Group
        title="Browsing data"
        keywords="clear history paths export html json cookies sign out cache storage quit profile"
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
        <Row label="History & paths" keywords="Every page saved across your paths.">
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
                  <IconX size={13} aria-hidden />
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
        <Row label="Cached images and files" keywords="cache saved copies of pages images files">
          <button
            className="settings-btn"
            onClick={() => void api.clearBrowsingData('cache', clearScope)}
          >
            Clear
          </button>
        </Row>
        <Row
          label="Clear automatically on quit"
          keywords="clear temporary data when Cooper closes"
        >
          <select
            aria-label="Clear automatically on quit"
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
          keywords="Hide your IP address from WebRTC."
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

/** Sites ad blocking is off for: one row per site, adding is the list's last row. */
function AllowedSites({
  sites,
  onChange
}: {
  sites: string[]
  onChange: (next: string[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [input, setInput] = useState('')
  const normalized = normalizeHostClient(input)
  const add = () => {
    if (!normalized) return
    if (!sites.includes(normalized)) onChange([...sites, normalized])
    setInput('')
    setAdding(false)
  }
  const cancel = () => {
    setInput('')
    setAdding(false)
  }

  return (
    <>
      <Row
        label="Sites it’s off for"
        badge={sites.length ? String(sites.length) : undefined}
        keywords="allowed sites allowlist whitelist exceptions pause domain subdomains ads"
      >
        <button className="settings-btn" disabled={adding} onClick={() => setAdding(true)}>
          Add
        </button>
      </Row>
      {sites.map((host) => (
        <ListRow key={host} label={host} search={host}>
          <SiteLetter host={host} />
          <span className="settings-list-label">{host}</span>
          <button
            className="icon-btn settings-list-remove"
            aria-label={`Remove ${host}`}
            onClick={() => onChange(sites.filter((x) => x !== host))}
          >
            <IconX size={13} aria-hidden />
          </button>
        </ListRow>
      ))}
      {adding && (
        <ListRow label="Add a site" search="add site">
          <span className="settings-list-letter" aria-hidden>
            <IconPlus size={10} />
          </span>
          <input
            className="settings-list-input"
            autoFocus
            value={input}
            placeholder="Type a site and press Return"
            spellCheck={false}
            aria-label="Site to allow ads on"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                cancel()
              }
            }}
            onBlur={() => {
              if (!input.trim()) cancel()
            }}
          />
        </ListRow>
      )}
    </>
  )
}

/** Custom uBO / ABP rules: a switch, and the rules box as its own row underneath. */
function CustomRules({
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
  const ruleCount = countActiveFilterLines(value)
  return (
    <>
      <Row
        label="Use custom filter rules"
        badge={enabled && ruleCount > 0 ? String(ruleCount) : undefined}
        keywords="use my own rules custom filters cosmetic network ublock origin adblock plus syntax"
        info="Use uBlock Origin or Adblock Plus syntax."
      >
        <Toggle checked={enabled} onChange={(v) => void onToggle(v)} />
      </Row>
      <Reveal show={enabled} gap={2}>
        <div className="settings-row-block">
          <textarea
            className="settings-rules"
            rows={4}
            value={value}
            spellCheck={false}
            placeholder={'! Block a tracker or hide an element\n||ads.example.com^\nexample.com##.promo-banner'}
            aria-label="Custom filter rules"
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => void onCommit()}
          />
        </div>
      </Reveal>
    </>
  )
}

/** A compact list row (a site, an extension); `search` is what a settings search finds it by. */
function ListRow({
  label,
  search,
  tall,
  sub,
  children
}: {
  label: string
  search?: string
  tall?: boolean
  /** Sits under a heading row, one tone back from it. */
  sub?: boolean
  children: React.ReactNode
}) {
  if (!useMatch(label, search).show) return null
  return (
    <div className="settings-row settings-list-row" data-tall={tall || undefined} data-sub={sub || undefined}>
      {children}
    </div>
  )
}

interface UndoEntry {
  /** The removed item's own id: its row comes back as soon as the list has it again. */
  id: string
  message: string
  search: string
  /** Removed from the keyboard, so Undo takes the focus the row had. */
  focus: boolean
  /** Resolves false when it can't be brought back any more. */
  undo: () => Promise<boolean>
}

/** Rows that stand in for removed list items for a few seconds, each offering Undo. */
function useUndoRows() {
  const [gone, setGone] = useState<(UndoEntry & { at: number })[]>([])
  const drop = (entry: UndoEntry) => setGone((g) => g.filter((x) => x !== entry))
  const place = (ids: string[], entries: (UndoEntry & { at: number })[]) => {
    const order: (string | UndoEntry)[] = [...ids]
    for (const x of [...entries].sort((a, b) => a.at - b.at)) order.splice(x.at, 0, x)
    return order
  }
  return {
    empty: gone.length === 0,
    /** `ids` is the list as it is now, still holding the item about to go. */
    add(ids: string[], entry: UndoEntry) {
      setGone((g) => {
        const rest = g.filter((x) => x.id !== entry.id && !ids.includes(x.id))
        const at = place(ids, rest).indexOf(entry.id)
        return [...rest, { ...entry, at: Math.max(0, at) }]
      })
    },
    /** The list's rows with the undo rows in the places they left. */
    merge<T>(items: T[], idOf: (item: T) => string, row: (item: T) => React.ReactNode): React.ReactNode[] {
      const byId = new Map(items.map((item) => [idOf(item), item]))
      return place([...byId.keys()], gone.filter((x) => !byId.has(x.id))).map((x) =>
        typeof x === 'string' ? row(byId.get(x)!) : <UndoRow key={`undo-${x.id}`} entry={x} onDone={() => drop(x)} />
      )
    }
  }
}

function UndoRow({ entry, onDone }: { entry: UndoEntry; onDone: () => void }) {
  const { show: matches } = useMatch(entry.search, entry.message)
  const row = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [leaving, setLeaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    if (entry.focus) button.current?.focus()
    // It holds its place while pointed at or focused, so nothing slides under the cursor.
    let timer = setTimeout(function expire() {
      const el = row.current
      if (el && (el.matches(':hover') || el.contains(document.activeElement))) timer = setTimeout(expire, 800)
      else {
        setLeaving(true)
        timer = setTimeout(() => done.current(), 220)
      }
    }, 6000)
    return () => clearTimeout(timer)
  }, [])

  if (!matches) return null
  return (
    <Reveal show={!leaving} gap={2}>
      <div ref={row} className="settings-row settings-list-row settings-undo-row" data-sub role="status">
        <span className="settings-list-label">{failed ? 'That can’t be undone any more' : entry.message}</span>
        {!failed && (
          <button
            ref={button}
            className="settings-undo-btn"
            onClick={async () => {
              if (await entry.undo()) done.current()
              else setFailed(true)
            }}
          >
            Undo
          </button>
        )}
      </div>
    </Reveal>
  )
}

/** The quiet last row of a list that adds to it. */
function AddRow({
  label,
  icon,
  hint,
  hintError,
  disabled,
  onClick
}: {
  label: string
  icon: React.ReactNode
  hint?: string
  hintError?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  if (!useMatch(label, hint).show) return null
  return (
    <button className="settings-row settings-add-row" disabled={disabled} onClick={onClick}>
      <span className="settings-add-icon">{icon}</span>
      <span className="settings-row-text">
        <span>{label}</span>
        {hint && (
          <span className="settings-row-hint" data-error={hintError || undefined}>
            {hint}
          </span>
        )}
      </span>
    </button>
  )
}

/** An extension's own app icon, or its first letter when it has none. */
function ExtIcon({ name, src }: { name: string; src?: string }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  if (src && !broken) {
    return <img className="settings-ext-icon" src={src} alt="" aria-hidden onError={() => setBroken(true)} />
  }
  return (
    <span className="settings-list-letter settings-ext-letter" aria-hidden>
      {[...new Intl.Segmenter().segment(name.trim())][0]?.segment.toUpperCase() ?? ''}
    </span>
  )
}

function SiteLetter({ host }: { host: string }) {
  return (
    <span className="settings-list-letter" aria-hidden>
      {host.replace(/^www\./, '').slice(0, 1).toUpperCase()}
    </span>
  )
}

/** A ⋯ button that opens a small menu of a row's less common actions. */
function RowMenu({
  label,
  busy,
  children
}: {
  label: string
  /** Swap the dots for a spinner while the row's action runs. */
  busy?: boolean
  children: (close: () => void) => React.ReactNode
}) {
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ right: number; top?: number; bottom?: number } | null>(null)
  const close = () => setPos(null)

  const toggle = () => {
    if (pos) return close()
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    // Open downward unless the row sits in the lower third of the window.
    const up = r.bottom > window.innerHeight * 0.66
    setPos({
      right: window.innerWidth - r.right,
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 })
    })
  }

  useEffect(() => {
    if (!pos) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
        btn.current?.focus()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])]
        if (!items.length) return
        e.preventDefault()
        const from = items.indexOf(document.activeElement as HTMLElement)
        const next = e.key === 'ArrowDown' ? from + 1 : from < 0 ? items.length - 1 : from - 1
        items[(next + items.length) % items.length].focus()
      }
    }
    const onScroll = () => close()
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onScroll)
    document.addEventListener('scroll', onScroll, true)
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onScroll)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [pos])

  return (
    <>
      <button
        ref={btn}
        className="icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        data-open={pos ? '' : undefined}
        onClick={toggle}
      >
        {busy ? (
          <IconLoader2 size={15} className="settings-spin" aria-hidden />
        ) : (
          <IconDots size={16} aria-hidden />
        )}
      </button>
      {pos &&
        createPortal(
          <div
            ref={menu}
            className="settings-menu"
            role="menu"
            aria-label={label}
            data-up={pos.bottom !== undefined || undefined}
            style={pos}
          >
            {children(close)}
          </div>,
          document.body
        )}
    </>
  )
}

/** "Camera and microphone allowed, notifications blocked" */
function permissionSummary(kinds: [SitePermissionKind, 'allow' | 'deny'][]): string {
  const list = (decision: 'allow' | 'deny', word: string) => {
    const names = kinds.filter(([, d]) => d === decision).map(([k]) => PERMISSION_KIND_LABELS[k].toLowerCase())
    if (!names.length) return ''
    const last = names.pop()
    return `${names.length ? `${names.join(', ')} and ` : ''}${last} ${word}`
  }
  const text = [list('allow', 'allowed'), list('deny', 'blocked')].filter(Boolean).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** What each site was allowed or refused: a row per site, changed or forgotten from its menu. */
function SitePermissionsRow({
  permissions,
  onToggle,
  onForgetSite,
  onForgetAll,
  onRestore
}: {
  permissions: Settings['sitePermissions']
  onToggle: (origin: string, kind: SitePermissionKind, current: 'allow' | 'deny') => Promise<void>
  onForgetSite: (origin: string) => Promise<void>
  onForgetAll: () => Promise<void>
  onRestore: (gone: Settings['sitePermissions']) => Promise<void>
}) {
  const origins = Object.keys(permissions).sort()
  const undo = useUndoRows()
  const forget = (id: string, message: string, gone: Settings['sitePermissions'], focus: boolean) =>
    undo.add(origins, {
      id,
      message,
      focus,
      search: `Saved permissions ${Object.keys(gone).join(' ')}`,
      undo: async () => {
        await onRestore(gone)
        return true
      }
    })

  return (
    <>
      <Row
        label="Saved permissions"
        badge={origins.length ? String(origins.length) : undefined}
        keywords={`camera microphone location clipboard notifications allowed blocked refused forget choices reset ${origins.join(' ')}`}
      >
        {origins.length > 0 && (
          <button
            className="settings-btn"
            onClick={(e) => {
              const n = origins.length
              forget('all', `Forgot ${plural(n, 'site')}. ${n === 1 ? 'It' : 'They'} will ask again.`, permissions, e.detail === 0)
              void onForgetAll()
            }}
          >
            Forget all
          </button>
        )}
      </Row>
      {undo.merge(
        origins,
        (origin) => origin,
        (origin) => {
          const host = displayOrigin(origin)
          const entries = Object.entries(permissions[origin] ?? {}) as [SitePermissionKind, 'allow' | 'deny'][]
          return (
            <ListRow key={origin} label={host} search="Saved permissions" sub>
              <SiteLetter host={host} />
              <span className="settings-list-title">{host}</span>
              <span className="settings-list-meta">{permissionSummary(entries)}</span>
              <RowMenu label={`Permissions for ${host}`}>
                {(close) => (
                  <>
                    {entries.map(([kind, decision]) => (
                      <button
                        key={kind}
                        role="menuitem"
                        className="settings-menu-item"
                        title={`Click to ${decision === 'allow' ? 'block' : 'allow'}`}
                        onClick={() => void onToggle(origin, kind, decision)}
                      >
                        {PERMISSION_KIND_LABELS[kind]}
                        <span className="settings-menu-state">{decision === 'allow' ? 'Allowed' : 'Blocked'}</span>
                      </button>
                    ))}
                    <div className="settings-menu-sep" />
                    <button
                      role="menuitem"
                      className="settings-menu-item"
                      data-danger
                      onClick={(e) => {
                        close()
                        forget(origin, `${host} forgotten. It will ask again.`, { [origin]: permissions[origin] ?? {} }, e.detail === 0)
                        void onForgetSite(origin)
                      }}
                    >
                      <IconTrash size={14} aria-hidden />
                      Forget site
                    </button>
                  </>
                )}
              </RowMenu>
            </ListRow>
          )
        }
      )}
      {origins.length === 0 && undo.empty && (
        <ListRow label="No saved permissions" search="Saved permissions" sub>
          <span className="settings-list-note">Sites you allow or block will show up here.</span>
        </ListRow>
      )}
    </>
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
          <span className="settings-row-label">Network proxy <InfoTip label="Network proxy" text={hint} /></span>
        </div>
        <select
          aria-label="Network proxy"
          value={draft.mode}
          onChange={(e) => {
            const mode = e.target.value as ProxyMode
            const next = { ...draft, mode }
            setDraft(next)
            if (mode === 'system' || mode === 'direct') void commit(next)
          }}
        >
          <option value="system">System settings</option>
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

/** Stacked row: label on top, visual thumbnails underneath. */
function VisualRow({
  label,
  keywords,
  info,
  children
}: {
  label: string
  keywords?: string
  info?: string
  children: React.ReactNode
}) {
  if (!useMatch(label, keywords, info).show) return null
  return (
    <div className="settings-row settings-row-visual">
      <div className="settings-row-text">
        <span className="settings-row-label">
          {label}
          {info && <InfoTip text={info} label={label} />}
        </span>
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
    icon: protonPassIcon,
    detail: 'Encrypted logins, 2FA and email aliases',
    url: 'https://chromewebstore.google.com/detail/proton-pass-free-password/ghmbeldphafepmbegfdlkpapadhbakde'
  },
  {
    id: 'nngceckbapebfimnlniiiahkandclblb',
    name: 'Bitwarden',
    icon: bitwardenIcon,
    detail: 'Open source, with passkeys',
    url: 'https://chromewebstore.google.com/detail/bitwarden-password-manage/nngceckbapebfimnlniiiahkandclblb'
  },
  {
    id: 'fdjamakpfbbddfjaooikfcpapjohcfmg',
    name: 'Dashlane',
    icon: dashlaneIcon,
    detail: 'Autofill, generator and breach alerts',
    url: 'https://chromewebstore.google.com/detail/dashlane-password-manager/fdjamakpfbbddfjaooikfcpapjohcfmg'
  }
] as const

function PasswordsSection({
  spaces,
  sections,
  s,
  status,
  extensions,
  onUpdate,
  onRefreshStatus,
  onOpenExtensions
}: {
  s: Settings
  spaces: Space[]
  sections: SectionSummary[]
  status: PasswordVaultStatus | null
  extensions: ExtensionInfo[]
  onUpdate: (patch: Partial<Settings>) => Promise<Settings>
  onRefreshStatus: () => Promise<void>
  onOpenExtensions: () => void
}) {
  const activeExtensions = extensions.filter((x) => !x.error)
  const passwordExtensions = activeExtensions.filter((x) => PASSWORD_EXTENSION_PATTERN.test(x.name))
  const installedIds = new Set(activeExtensions.map((x) => x.id))
  const usingExtension = s.passwordManager === 'extension'

  return (
    <>
      <Group
        title="Password manager"
        untitled
        keywords="manage passwords with cooper extension proton pass bitwarden dashlane chrome web store"
      >
        <Row
          label="Password manager"
          keywords="manage passwords with"
          info={usingExtension ? 'Cooper’s own save and fill popups are paused.' : `Saved in ${keychainName()}.`}
        >
          <div className="settings-segmented" role="radiogroup" aria-label="Password manager">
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

        {usingExtension &&
          passwordExtensions.map((x) => (
            <ListRow key={x.id} label={x.name} search="connected extension">
              <ExtIcon name={x.name} src={x.icon} />
              <div className="settings-row-text">
                <span className="settings-row-label">{x.name}</span>
              </div>
              <button className="settings-btn" onClick={onOpenExtensions}>
                Manage
              </button>
            </ListRow>
          ))}

        {!usingExtension &&
          passwordExtensions.map((x) => (
            <ListRow key={x.id} label={x.name} search="extension detected">
              <ExtIcon name={x.name} src={x.icon} />
              <div className="settings-row-text">
                <span className="settings-row-label">{x.name} is installed</span>
              </div>
              <button className="settings-btn" onClick={() => void onUpdate({ passwordManager: 'extension' })}>
                Use extension
              </button>
            </ListRow>
          ))}
      </Group>

      {usingExtension && passwordExtensions.length === 0 && (
        <Group
          title="Get a password manager"
          keywords="recommended extensions install chrome web store proton pass bitwarden dashlane 1password icloud"
          hint="1Password and iCloud Passwords need their desktop app, which Cooper can’t connect to."
        >
          {RECOMMENDED_PASSWORD_EXTENSIONS.map((ext) => (
            <ListRow key={ext.id} label={ext.name} search={ext.detail}>
              <ExtIcon name={ext.name} src={ext.icon} />
              <div className="settings-row-text">
                <span className="settings-row-label">{ext.name} <InfoTip label={ext.name} text={ext.detail} /></span>
              </div>
              {installedIds.has(ext.id) ? (
                <span className="settings-row-hint">Installed</span>
              ) : (
                <button className="settings-btn" onClick={() => void api.openWebStore(ext.url)}>
                  Install
                </button>
              )}
            </ListRow>
          ))}
          <AddRow
            label="Browse the Chrome Web Store"
            icon={<IconExternalLink size={14} aria-hidden />}
            onClick={() => void api.openWebStore()}
          />
        </Group>
      )}

      <Group
        title="Your passwords"
        keywords="vault keychain touch id save autofill sign-in passkeys webauthn never asked import export csv generate"
      >
        <PasswordManager
          spaces={spaces}
          sections={sections}
          status={status}
          paused={usingExtension}
          onRefreshStatus={onRefreshStatus}
        />
        <Reveal show={!usingExtension} gap={2} className="settings-reveal-rows">
            <Row
              label="Offer to save passwords"
              keywords="Prompt after submitting a sign-in form."
              info="Choose Never for this site to stop future prompts."
            >
              <Toggle
                checked={s.offerSavePasswords}
                onChange={(v) => void onUpdate({ offerSavePasswords: v })}
              />
            </Row>
            <Row
              label="Autofill passwords"
              keywords="fill in sign-ins saved accounts appear under sign-in boxes"
            >
              <Toggle
                checked={s.autofillPasswords}
                onChange={(v) => void onUpdate({ autofillPasswords: v })}
              />
            </Row>
            <Row label="Verify before every fill" keywords="Require device authentication even when unlocked.">
              <Toggle checked={s.requireTouchIdToFill} onChange={v => void onUpdate({ requireTouchIdToFill: v })} />
            </Row>
        </Reveal>
        <Row label="Lock after inactivity" info="Locks immediately on sleep or screen lock. Copied passwords clear after 30 seconds.">
          <select aria-label="Lock after inactivity" className="settings-btn" value={s.passwordLockMinutes ?? 5}
            onChange={e => void onUpdate({ passwordLockMinutes: Number(e.target.value) }).then(() => api.passwordActivity())}>
            {[1, 5, 15, 30].map(n => <option key={n} value={n}>{n} min</option>)}
          </select>
        </Row>
        <Row
          label="Offer passkeys"
          keywords={`${isMac() ? 'Touch ID' : isWin() ? 'Windows Hello' : 'Biometrics'} or security keys on supported sites.`}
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
            keywords="open Apple Passwords app Safari"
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

/** Sites told never to offer saving passwords, with Forget all + individual removal. */
function NeverAskedRow({
  sites,
  onChange
}: {
  sites: string[]
  onChange: (next: string[]) => void
}) {
  const m = useMatch('Sites never asked', 'Never save passwords on these sites', 'told to stop offering forget excluded passwords', sites.join(' '))
  if (!m.show) return null

  return (
    <div className="settings-row settings-row-visual">
      <div className="shortcut-head">
        <div className="settings-row-text">
          <span className="settings-row-label">
            Never save passwords on these sites
            <span className="settings-badge">{sites.length}</span>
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
                <IconX size={11} aria-hidden />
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
    'Autofill contact details', 'Fill in your contact details',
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
          <span className="settings-row-label">
            Autofill contact details
            <InfoTip label="Autofill contact details" text={`Your contact details stay on this ${deviceNoun()}.`} />
          </span>
        </div>
        <Toggle label="Autofill contact details" checked={enabled} onChange={onToggle} />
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
      <IconInfoCircle size={13} aria-hidden />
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
/** "Version 0.1.10 (Official build, Chromium 146…) (arm64)", like Chrome's About line. */
function buildLine(info: AppInfo): string {
  const kind = info.channel === 'beta' ? 'Beta build' : info.channel === 'dev' ? 'Development build' : 'Official build'
  return `Version ${info.version} (${kind}, Chromium ${info.chrome}) (${info.arch})${featuresFor(info.channel).experimental ? ' · Experimental features enabled' : ''}`
}

/** The About row: which version it is about, a few words of status, and the glyph beside them. */
function aboutStatus(
  info: AppInfo | null,
  u: UpdateState | null
): { tone: 'good' | 'accent' | 'muted' | 'error'; icon: typeof IconCircleCheck; spin?: boolean; version: string; text: string } {
  const current = info?.version ?? u?.currentVersion ?? ''
  const next = u?.version ?? current
  switch (u?.status) {
    case 'disabled':
      return { tone: 'muted', icon: IconInfoCircle, version: current, text: 'Updates are off in Dev' }
    case 'checking':
      return { tone: 'muted', icon: IconLoader2, spin: true, version: current, text: 'Checking…' }
    case 'downloading':
      return {
        tone: 'accent',
        icon: IconCircleArrowDown,
        version: next,
        text: u.progress !== null ? `Downloading, ${Math.round(u.progress)}%` : 'Downloading…'
      }
    case 'installing':
      return { tone: 'muted', icon: IconLoader2, spin: true, version: next, text: 'Restarting…' }
    case 'ready':
      return u.manualDownload
        ? { tone: 'accent', icon: IconCircleArrowDown, version: next, text: 'Downloaded' }
        : { tone: 'accent', icon: IconRefresh, version: next, text: 'Ready to install' }
    case 'available':
      return { tone: 'accent', icon: IconCircleArrowDown, version: next, text: 'Available' }
    case 'up-to-date':
      return { tone: 'good', icon: IconCircleCheck, version: current, text: 'Up to date' }
    case 'error':
      return { tone: 'error', icon: IconAlertCircle, version: current, text: 'Couldn’t check for updates' }
    default:
      return { tone: 'muted', icon: IconCircleCheck, version: current, text: 'Checks automatically' }
  }
}

/** The About masthead: logotype (marked on Beta and Dev) and creator, then the live update status under a hairline. */
function AboutMasthead({ info, updateState }: { info: AppInfo | null; updateState: UpdateState | null }) {
  const m = useMatch('Cooper', 'version update updates beta channel electron chromium node architecture creator mark alp markalp.design')
  const page = useContext(PageOf)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1200)
    return () => clearTimeout(t)
  }, [copied])
  if (!m.show) return null

  const u = updateState
  const status = aboutStatus(info, u)
  const StatusIcon = status.icon
  const channel = (u?.channel ?? info?.channel) ?? 'stable'
  const busy = u?.status === 'checking' || u?.status === 'downloading' || u?.status === 'installing'

  let action: React.ReactNode = null
  if (u) {
    if (u.status === 'ready' && !u.manualDownload) {
      action = (
        <button className="settings-btn settings-btn-primary" onClick={() => void api.installUpdate()}>
          Restart
        </button>
      )
    } else if (u.status === 'available' || (u.manualDownload && u.status === 'ready')) {
      action = (
        <button className="settings-btn settings-btn-primary" onClick={() => void api.installUpdate()}>
          {u.manualDownload
            ? u.status === 'ready'
              ? 'Open installer'
              : 'Download'
            : 'Update'}
        </button>
      )
    } else {
      action = (
        <button
          className="settings-btn"
          disabled={u.channel === 'dev' || busy}
          onClick={() => void api.checkForUpdates()}
        >
          {u.status === 'downloading'
            ? 'Update'
            : u.status === 'installing'
              ? 'Restart'
              : u.status === 'error'
                ? 'Try again'
                : 'Check for updates'}
        </button>
      )
    }
  }

  return (
    <div className="settings-group" data-title="Cooper">
      {m.q && page && <Crumb page={page} group="Cooper" />}
      <div className="about-card">
        <div className="about-hero">
          <CooperLogotype className="about-logotype" role="img" aria-label="Cooper" aria-hidden={undefined} />
          {channel !== 'stable' && <span className="about-channel">{channel === 'beta' ? 'Beta' : 'Dev'}</span>}
          <span className="about-creator">
            by{' '}
            <button className="about-creator-link" onClick={() => void api.openAboutLink('creator')}>
              markalp.design
            </button>
          </span>
        </div>
        {/* A settings-row, so a search for "version" keeps this card on screen. */}
        <div className="settings-row about-status">
          {u?.status === 'downloading' && u.progress !== null && (
            <span className="load-layer" style={{ clipPath: `inset(0 ${100 - u.progress}% 0 0)` }} aria-hidden />
          )}
          <span className="about-status-icon" data-tone={status.tone}>
            <StatusIcon key={status.text.split(',')[0]} size={18} className={status.spin ? 'about-spin' : undefined} aria-hidden />
          </span>
          <div className="about-status-line">
            {status.version && (
              <button
                className="about-version"
                title={info ? `Copy: ${buildLine(info)}` : undefined}
                disabled={!info}
                onClick={() => {
                  if (info) void navigator.clipboard.writeText(buildLine(info)).then(() => setCopied(true), () => {})
                }}
              >
                {copied ? 'Copied' : status.version}
              </button>
            )}
            <span className="about-status-text" title={(u?.status === 'error' && u.error) || undefined}>
              {status.text}
            </span>
          </div>
          {action}
        </div>
      </div>
    </div>
  )
}

const FEEDBACK_EMAIL = 'info@markalp.design'

/** Starts an email to Cooper's maker, with the build line at the foot of the draft. */
function AboutFeedback({ info, mailtoHandler }: { info: AppInfo | null; mailtoHandler: MailtoHandlerId }) {
  if (!useMatch('Found something wrong?', 'send feedback report bug problem issue contact support email help').show) return null
  const body = info ? `\r\n\r\n\r\n${buildLine(info)}, ${systemName()}` : ''
  const mailto = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Cooper feedback')}&body=${encodeURIComponent(body)}`
  // Null for the system mail app, which opens the link itself.
  const webmail = resolveMailto(mailto, mailtoHandler)
  return (
    <div className="settings-group">
      <div className="settings-group-rows">
        <div className="settings-row about-feedback">
          <span className="about-feedback-icon" aria-hidden>
            <IconMail size={17} />
          </span>
          <div className="settings-row-text">
            <span className="settings-row-label">Found something wrong?</span>
            <span className="settings-row-hint">Opens a draft with the version already in it</span>
          </div>
          <a
            className="settings-btn"
            href={mailto}
            onClick={(e) => {
              if (!webmail) return
              e.preventDefault()
              void api.openInput(webmail)
            }}
          >
            Send feedback
          </a>
        </div>
      </div>
    </div>
  )
}

/** Copyright and open-source credits, in their own quiet card at the foot of About. */
function AboutCredits() {
  if (!useMatch('copyright license mit open source credits chromium electron').show) return null
  const link = (to: AboutLink, text: string) => (
    <button className="about-link" onClick={() => void api.openAboutLink(to)}>
      {text}
    </button>
  )
  return (
    <div className="about-credits">
      <p>Copyright 2026 The Cooper Authors. Released under the {link('license', 'MIT License')}.</p>
      <p>
        Cooper is made possible by the {link('chromium', 'Chromium')} and {link('electron', 'Electron')} open source
        projects and other {link('credits', 'open source software')}.
      </p>
    </div>
  )
}

const RowLabel = createContext<string | undefined>(undefined)

function Row({
  label,
  keywords,
  badge,
  detail,
  hint,
  info,
  hintError,
  muted,
  children
}: {
  label: string
  /** Searchable aliases and explanations that do not need a second line. */
  keywords?: string
  badge?: string
  detail?: string
  hint?: string
  /** The longer explanation, shown in a tooltip beside the label. */
  info?: string
  hintError?: boolean
  muted?: boolean
  children?: React.ReactNode
}) {
  if (!useMatch(label, keywords, detail, hint, info).show) return null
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
      <RowLabel.Provider value={label}>{children}</RowLabel.Provider>
    </div>
  )
}

function Toggle({
  label,
  checked,
  disabled,
  onChange
}: {
  label?: string
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  const rowLabel = useContext(RowLabel)
  return (
    <button
      role="switch"
      aria-label={label ?? rowLabel}
      aria-checked={checked}
      disabled={disabled}
      className="settings-toggle"
      onClick={() => !disabled && onChange(!checked)}
    >
      <span />
    </button>
  )
}
