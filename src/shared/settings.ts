import { normalizeShortcuts, type ShortcutOverrides } from './shortcuts'

export const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
} as const

export type SearchEngineId = keyof typeof SEARCH_ENGINES
export type ThemeMode = 'system' | 'light' | 'dark'
export type StartupMode = 'restore' | 'new-trail'
export type DownloadsClickMode = 'popover' | 'page'
export type TrailIconMode = 'favicons' | 'letters'
export type AutoFoldMode = 'never' | 'older' | 'inactive'
export type NewTrailPosition = 'top' | 'bottom'
export type CmdClickLinkMode = 'background' | 'foreground' | 'new-trail'
export type SameSiteLinksMode = 'branch' | 'replace'
export type MiddleClickRowMode = 'unload' | 'close' | 'none'
export type SpaceSpacingMode = 'compact' | 'comfortable' | 'spacious'

export const MAILTO_HANDLERS = {
  system: { name: 'Your mail app' },
  gmail: { name: 'Gmail' },
  fastmail: { name: 'Fastmail' },
  outlook: { name: 'Outlook' },
  proton: { name: 'Proton Mail' },
  hey: { name: 'HEY' }
} as const

export type MailtoHandlerId = keyof typeof MAILTO_HANDLERS

export interface SiteShortcut {
  keyword: string
  name: string
  /** Target URL with `%s` placeholder for the query (or query appended at end). */
  url: string
}

export const DEFAULT_SITE_SHORTCUTS: SiteShortcut[] = [
  { keyword: 'yt', name: 'YouTube', url: 'https://www.youtube.com/results?search_query=%s' },
  { keyword: 'w', name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { keyword: 'gh', name: 'GitHub', url: 'https://github.com/search?q=%s' }
]

export const WARM_OPTIONS = [1, 3, 5, 8, 12] as const
export const DEFAULT_ZOOM_OPTIONS = [75, 80, 90, 100, 110, 125, 150] as const

export interface Settings {
  searchEngine: SearchEngineId
  /** Live query completions from the search engine while typing in a new trail. */
  searchSuggestions: boolean
  /** Keyword search shortcuts, e.g. "yt cats" → YouTube search. */
  siteShortcuts: SiteShortcut[]
  /** Alternate search engine used when pressing Shift+Return, or null when off. */
  shiftReturnEngine: SearchEngineId | null
  /** Pressing Return in a new trail opens the top suggestion instead of searching typed text. */
  returnTakesTopSuggestion: boolean
  /** Space that links from other apps open in; null = whichever is active. */
  externalLinksSpaceId: string | null
  /** Links from other apps switch to an existing page with the same URL instead of opening a new trail. */
  reuseExistingTrail: boolean
  /** Require pressing Escape twice to exit full screen. */
  doubleEscFullscreen: boolean
  /** Where mailto: links open: the system mail app or a webmail compose page. */
  mailtoHandler: MailtoHandlerId
  /** Ask for confirmation before ⌘Q / Quit closes Cooper. */
  confirmQuit: boolean
  /** What Cooper opens on launch: last trails or a fresh trail. */
  startupMode: StartupMode
  /** Extra hosts treated as sign-in pages (detours), e.g. "sso.acme.com". */
  signInHosts: string[]
  /** Empty = the system Downloads folder. */
  downloadsDir: string
  askWhereToSave: boolean
  /** Automatically pop open the downloads list when a download starts. */
  autoOpenDownloads: boolean
  /** Keep the downloads button visible even when the downloads list is empty. */
  alwaysShowDownloadsButton: boolean
  /** Clicking the downloads button opens the quick popover or the full Downloads trail. */
  downloadsClickMode: DownloadsClickMode
  /** Built-in ad and tracker blocking. */
  adBlock: boolean
  /** UI color theme: follow macOS, or force light/dark. */
  theme: ThemeMode
  /** Darken web pages that don't provide a dark theme when Cooper is dark. */
  forceDarkPages: boolean
  /** Inset the page with rounded corners as a card, or run it edge to edge. */
  pageCard: boolean
  /** Show a thin loading progress line along the top edge of the page. */
  loadingLine: boolean
  /** Taller trail rows and slightly larger titles in the sidebar. */
  roomierTrails: boolean
  /** Crisp black or white trail text instead of softly tinted text. */
  highContrastText: boolean
  /** Show site favicons or initial letters on trail rows. */
  trailIcons: TrailIconMode
  /** Faster, shorter slide transitions when switching profiles. */
  snappySpaces: boolean
  /** Minimize UI animations across the app. */
  reduceMotion: boolean
  sidebarWidth: number
  /** Hovering the left edge floats the sidebar out when it's hidden. */
  peekSidebar: boolean
  /** Fold trails automatically: never, older than today, or any inactive trail. */
  autoFoldMode: AutoFoldMode
  /** Where new trails appear in the sidebar or folder. */
  newTrailPosition: NewTrailPosition
  /** What ⌘-click / middle-click on a web page link does. */
  cmdClickLink: CmdClickLinkMode
  /** Whether clicking a link on the same site branches or stays on the current page. */
  sameSiteLinks: SameSiteLinksMode
  /** Default behavior when closing a page with children (⌘W / ×). */
  defaultCloseMode: 'page' | 'branch'
  /** What middle-clicking a page row in the sidebar does. */
  middleClickRow: MiddleClickRowMode
  /** When pressing ⌘T inside a folder, open the new trail in that folder. */
  newTrailInActiveFolder: boolean
  /** When pressing ⌘T inside a sidebar Space, open the new trail in that Space. */
  newTrailInActiveSpace: boolean
  /** Accordion mode: expanding a sidebar Space collapses the other Spaces in that profile. */
  singleOpenSpace: boolean
  /** Default icon or emoji applied to newly created sidebar Spaces (empty = default Stack). */
  defaultSpaceIcon: string
  /** Extra vertical separation above each sidebar Space. */
  spaceSpacing: SpaceSpacingMode
  /** Show trail counts on collapsed sidebar Spaces. */
  showSpaceCounts: boolean
  /** Show the New Space button beside Downloads in the sidebar footer. */
  showNewSpaceButton: boolean
  /** Number of background pages kept alive in memory besides the visible one. */
  warmPages: number
  /** Exempt pages currently playing audio from background unloading. */
  keepAudibleLoaded: boolean
  /** Show branch hint on the current row and cursor when holding ⌘ over a link. */
  showCmdHint: boolean
  /** Restore scroll position when reloading an unloaded page. */
  restoreScroll: boolean
  /** Two-finger trackpad swipe navigates back and forward. */
  swipeNavigation: boolean
  /** Horizontal trackpad swipe on the sidebar switches profiles. */
  swipeSpaces: boolean
  /** Default zoom percentage for sites without a custom zoom (e.g. 100). */
  defaultZoom: number
  /** Zoom level per hostname (Chromium zoom levels; 0 = 100%). */
  zoom: Record<string, number>
  /** Custom keyboard shortcut overrides (Electron accelerators; `''` = disabled). */
  shortcuts: ShortcutOverrides
}

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'google',
  searchSuggestions: true,
  siteShortcuts: DEFAULT_SITE_SHORTCUTS,
  shiftReturnEngine: null,
  returnTakesTopSuggestion: false,
  externalLinksSpaceId: null,
  reuseExistingTrail: false,
  doubleEscFullscreen: false,
  mailtoHandler: 'system',
  confirmQuit: false,
  startupMode: 'restore',
  signInHosts: [],
  downloadsDir: '',
  askWhereToSave: false,
  autoOpenDownloads: true,
  alwaysShowDownloadsButton: true,
  downloadsClickMode: 'popover',
  adBlock: true,
  theme: 'system',
  forceDarkPages: false,
  pageCard: true,
  loadingLine: false,
  roomierTrails: false,
  highContrastText: false,
  trailIcons: 'favicons',
  snappySpaces: false,
  reduceMotion: false,
  sidebarWidth: 280,
  peekSidebar: true,
  autoFoldMode: 'older',
  newTrailPosition: 'top',
  cmdClickLink: 'background',
  sameSiteLinks: 'branch',
  defaultCloseMode: 'page',
  middleClickRow: 'unload',
  newTrailInActiveFolder: false,
  newTrailInActiveSpace: true,
  singleOpenSpace: false,
  defaultSpaceIcon: '',
  spaceSpacing: 'comfortable',
  showSpaceCounts: true,
  showNewSpaceButton: true,
  warmPages: 3,
  keepAudibleLoaded: true,
  showCmdHint: true,
  restoreScroll: true,
  swipeNavigation: true,
  swipeSpaces: true,
  defaultZoom: 100,
  zoom: {},
  shortcuts: {}
}

export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 420

/** Fills in anything missing or malformed from an older/edited settings blob. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings> & { autoFoldTrails?: boolean }
  const s = { ...DEFAULT_SETTINGS, ...r }
  if (r.autoFoldMode === undefined && r.autoFoldTrails === false) s.autoFoldMode = 'never'
  if (s.autoFoldMode !== 'never' && s.autoFoldMode !== 'older' && s.autoFoldMode !== 'inactive') {
    s.autoFoldMode = DEFAULT_SETTINGS.autoFoldMode
  }
  if (s.newTrailPosition !== 'top' && s.newTrailPosition !== 'bottom') s.newTrailPosition = DEFAULT_SETTINGS.newTrailPosition
  if (s.cmdClickLink !== 'background' && s.cmdClickLink !== 'foreground' && s.cmdClickLink !== 'new-trail') {
    s.cmdClickLink = DEFAULT_SETTINGS.cmdClickLink
  }
  if (s.sameSiteLinks !== 'branch' && s.sameSiteLinks !== 'replace') s.sameSiteLinks = DEFAULT_SETTINGS.sameSiteLinks
  if (s.defaultCloseMode !== 'page' && s.defaultCloseMode !== 'branch') s.defaultCloseMode = DEFAULT_SETTINGS.defaultCloseMode
  if (s.middleClickRow !== 'unload' && s.middleClickRow !== 'close' && s.middleClickRow !== 'none') {
    s.middleClickRow = DEFAULT_SETTINGS.middleClickRow
  }
  if (s.spaceSpacing !== 'compact' && s.spaceSpacing !== 'comfortable' && s.spaceSpacing !== 'spacious') {
    s.spaceSpacing = DEFAULT_SETTINGS.spaceSpacing
  }
  if (typeof s.defaultSpaceIcon !== 'string') s.defaultSpaceIcon = ''
  s.defaultSpaceIcon = s.defaultSpaceIcon.trim()
  if (!(s.searchEngine in SEARCH_ENGINES)) s.searchEngine = DEFAULT_SETTINGS.searchEngine
  if (s.shiftReturnEngine !== null && !(s.shiftReturnEngine in SEARCH_ENGINES)) s.shiftReturnEngine = null
  if (!Array.isArray(r.siteShortcuts)) {
    s.siteShortcuts = DEFAULT_SITE_SHORTCUTS.map((x) => ({ ...x }))
  } else {
    s.siteShortcuts = r.siteShortcuts
      .filter((x): x is SiteShortcut => !!x && typeof x.keyword === 'string' && typeof x.url === 'string')
      .map((x) => ({
        keyword: x.keyword.trim().toLowerCase().replace(/\s+/g, ''),
        name: (x.name || x.keyword).trim(),
        url: x.url.trim()
      }))
      .filter((x) => x.keyword && x.url)
  }
  if (!(s.mailtoHandler in MAILTO_HANDLERS)) s.mailtoHandler = DEFAULT_SETTINGS.mailtoHandler
  if (s.startupMode !== 'restore' && s.startupMode !== 'new-trail') s.startupMode = DEFAULT_SETTINGS.startupMode
  if (s.downloadsClickMode !== 'popover' && s.downloadsClickMode !== 'page') {
    s.downloadsClickMode = DEFAULT_SETTINGS.downloadsClickMode
  }
  if (s.theme !== 'system' && s.theme !== 'light' && s.theme !== 'dark') s.theme = DEFAULT_SETTINGS.theme
  if (s.trailIcons !== 'favicons' && s.trailIcons !== 'letters') s.trailIcons = DEFAULT_SETTINGS.trailIcons
  if (!Array.isArray(s.signInHosts)) s.signInHosts = []
  s.signInHosts = s.signInHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean)
  if (typeof s.sidebarWidth !== 'number' || !Number.isFinite(s.sidebarWidth)) s.sidebarWidth = 280
  s.sidebarWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(s.sidebarWidth)))
  if (typeof s.warmPages !== 'number' || !Number.isFinite(s.warmPages)) s.warmPages = DEFAULT_SETTINGS.warmPages
  s.warmPages = Math.min(12, Math.max(1, Math.round(s.warmPages)))
  if (typeof s.defaultZoom !== 'number' || !Number.isFinite(s.defaultZoom)) s.defaultZoom = 100
  s.defaultZoom = Math.min(200, Math.max(50, Math.round(s.defaultZoom)))
  if (!s.zoom || typeof s.zoom !== 'object') s.zoom = {}
  s.shortcuts = normalizeShortcuts(r.shortcuts)
  return s
}
