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

export const MAILTO_HANDLERS = {
  system: { name: 'Your mail app' },
  gmail: { name: 'Gmail' },
  fastmail: { name: 'Fastmail' },
  outlook: { name: 'Outlook' },
  proton: { name: 'Proton Mail' },
  hey: { name: 'HEY' }
} as const

export type MailtoHandlerId = keyof typeof MAILTO_HANDLERS

export const WARM_OPTIONS = [1, 3, 5, 8, 12] as const
export const DEFAULT_ZOOM_OPTIONS = [75, 80, 90, 100, 110, 125, 150] as const

export interface Settings {
  searchEngine: SearchEngineId
  /** Live query completions from the search engine while typing in a new trail. */
  searchSuggestions: boolean
  /** Space that links from other apps open in; null = whichever is active. */
  externalLinksSpaceId: string | null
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
  /** Fold trails not used today down to their top page. */
  autoFoldTrails: boolean
  /** Number of background pages kept alive in memory besides the visible one. */
  warmPages: number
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
}

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'google',
  searchSuggestions: true,
  externalLinksSpaceId: null,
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
  autoFoldTrails: true,
  warmPages: 3,
  showCmdHint: true,
  restoreScroll: true,
  swipeNavigation: true,
  swipeSpaces: true,
  defaultZoom: 100,
  zoom: {}
}

export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 420

/** Fills in anything missing or malformed from an older/edited settings blob. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  const s = { ...DEFAULT_SETTINGS, ...r }
  if (!(s.searchEngine in SEARCH_ENGINES)) s.searchEngine = DEFAULT_SETTINGS.searchEngine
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
  return s
}
