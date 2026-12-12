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
/** How strongly the space's hue tints the UI. Hue stays per space. */
export type Colorway = 'vivid' | 'soft'
export type StartupMode = 'restore' | 'new-trail'
export type DownloadsClickMode = 'popover' | 'page'
export type TrailIconMode = 'favicons' | 'letters'
export type AutoFoldMode = 'never' | 'older' | 'inactive'
export type NewTrailPosition = 'top' | 'bottom'
export type CmdClickLinkMode = 'background' | 'foreground' | 'new-trail'
export type SameSiteLinksMode = 'branch' | 'replace'
export type MiddleClickRowMode = 'unload' | 'close' | 'none'
export type SpaceSpacingMode = 'compact' | 'comfortable' | 'spacious'
export type SitePermissionKind = 'camera' | 'microphone' | 'geolocation' | 'notifications' | 'clipboard'
export type PermissionDecision = 'allow' | 'deny'
export type SitePermissionsMap = Record<string, Partial<Record<SitePermissionKind, PermissionDecision>>>
export type ClearOnQuitMode = 'off' | 'cache' | 'cookies-and-cache'
export type ProxyMode = 'system' | 'direct' | 'manual' | 'pac'
export type ProxyProtocol = 'http' | 'https' | 'socks5'
export type PasswordManagerMode = 'cooper' | 'extension'

export interface ProxySettings {
  mode: ProxyMode
  protocol: ProxyProtocol
  host: string
  port: string
  bypass: string
  pacUrl: string
}

export const DEFAULT_PROXY: ProxySettings = {
  mode: 'system',
  protocol: 'http',
  host: '',
  port: '',
  bypass: 'localhost, 127.0.0.1',
  pacUrl: ''
}

export interface ContactProfile {
  fullName: string
  email: string
  phone: string
  street: string
  city: string
  postalCode: string
  country: string
}

export const DEFAULT_CONTACT_PROFILE: ContactProfile = {
  fullName: '',
  email: '',
  phone: '',
  street: '',
  city: '',
  postalCode: '',
  country: ''
}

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
  /** Shift-clicking a link opens a floating Peek preview over the current page. */
  shiftClickPeek: boolean
  /** Enable the floating video player and its controls. */
  pictureInPicture: boolean
  /** Automatically float a playing video when leaving its tab or switching apps. */
  floatingVideo: boolean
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
  /** Hostnames (and their subdomains) where ad and tracker blocking is paused. */
  adBlockAllowlist: string[]
  /** Enable custom uBlock Origin / Adblock Plus filter rules alongside the built-in lists. */
  adBlockCustomFiltersEnabled: boolean
  /** Custom filter rules in uBlock Origin / Adblock Plus syntax, one per line. */
  adBlockCustomFilters: string
  /** Block third-party cookies across sites. */
  blockThirdPartyCookies: boolean
  /** Strip known click-tracking query parameters (utm_*, fbclid, gclid, etc.) from links. */
  stripTrackingParams: boolean
  /** Send Global Privacy Control (Sec-GPC: 1) and DNT: 1 signals, and expose navigator.globalPrivacyControl. */
  globalPrivacyControl: boolean
  /** Trim cross-site Referer headers to origin only. */
  trimReferrer: boolean
  /** Upgrade http:// navigations to https:// automatically, falling back on failure. */
  httpsFirst: boolean
  /** Allow websites to ask for notification permission; off silently declines all requests. */
  allowNotifications: boolean
  /** Remembered per-origin site permission choices (camera, mic, location, notifications, clipboard). */
  sitePermissions: SitePermissionsMap
  /** Automatically clear cache or cookies+cache when Cooper quits. */
  clearOnQuit: ClearOnQuitMode
  /** Prevent WebRTC from exposing local/non-proxied IP addresses. */
  webrtcIpProtection: boolean
  /** Network proxy settings applied to all browser sessions. */
  proxy: ProxySettings
  /** Whether Cooper manages passwords itself or steps aside for a browser extension (e.g. Proton Pass, Bitwarden). */
  passwordManager: PasswordManagerMode
  /** Offer to save new or updated passwords after submitting a sign-in form. */
  offerSavePasswords: boolean
  /** Offer saved sign-ins in a dropdown when focusing a login field. */
  autofillPasswords: boolean
  /** Require Touch ID (when available) before autofilling a saved password into a page. */
  requireTouchIdToFill: boolean
  /** Automatically clear a copied password from the clipboard after 30 seconds. */
  autoClearCopiedPassword: boolean
  /** Allow websites to invoke passkeys / WebAuthn prompts. */
  allowPasskeys: boolean
  /** Hostnames where Cooper will never offer to save passwords. */
  passwordNeverSaveHosts: string[]
  /** Offer local contact details when filling name, email, phone, and address fields. */
  autofillContactDetails: boolean
  /** Local-only contact details used for form autofill. */
  contactProfile: ContactProfile
  /** UI color theme: follow macOS, or force light/dark. */
  theme: ThemeMode
  /** Vivid tints, or soft near-neutral ones. Lightness is fixed either way. */
  colorway: Colorway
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
  shiftClickPeek: true,
  pictureInPicture: false,
  floatingVideo: true,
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
  adBlockAllowlist: [],
  adBlockCustomFiltersEnabled: false,
  adBlockCustomFilters: '',
  blockThirdPartyCookies: false,
  stripTrackingParams: true,
  globalPrivacyControl: true,
  trimReferrer: true,
  httpsFirst: true,
  allowNotifications: true,
  sitePermissions: {},
  clearOnQuit: 'off',
  webrtcIpProtection: false,
  proxy: { ...DEFAULT_PROXY },
  passwordManager: 'cooper',
  offerSavePasswords: true,
  autofillPasswords: true,
  requireTouchIdToFill: false,
  autoClearCopiedPassword: true,
  allowPasskeys: true,
  passwordNeverSaveHosts: [],
  autofillContactDetails: false,
  contactProfile: { ...DEFAULT_CONTACT_PROFILE },
  theme: 'system',
  colorway: 'vivid',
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
  s.pictureInPicture = r.pictureInPicture === true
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
  if (s.colorway !== 'vivid' && s.colorway !== 'soft') s.colorway = DEFAULT_SETTINGS.colorway
  if (s.trailIcons !== 'favicons' && s.trailIcons !== 'letters') s.trailIcons = DEFAULT_SETTINGS.trailIcons
  if (!Array.isArray(s.signInHosts)) s.signInHosts = []
  s.signInHosts = s.signInHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean)
  if (!Array.isArray(s.adBlockAllowlist)) s.adBlockAllowlist = []
  s.adBlockAllowlist = [...new Set(s.adBlockAllowlist.map((h) => String(h).trim().toLowerCase().replace(/^\.+|\.+$/g, '')).filter(Boolean))]
  if (typeof s.adBlockCustomFilters !== 'string') s.adBlockCustomFilters = ''
  if (s.clearOnQuit !== 'off' && s.clearOnQuit !== 'cache' && s.clearOnQuit !== 'cookies-and-cache') {
    s.clearOnQuit = DEFAULT_SETTINGS.clearOnQuit
  }
  const rawPerms = r.sitePermissions && typeof r.sitePermissions === 'object' ? r.sitePermissions : {}
  const validKinds = new Set<SitePermissionKind>(['camera', 'microphone', 'geolocation', 'notifications', 'clipboard'])
  const cleanPerms: SitePermissionsMap = {}
  for (const [origin, map] of Object.entries(rawPerms)) {
    if (!origin || !map || typeof map !== 'object') continue
    const entry: Partial<Record<SitePermissionKind, PermissionDecision>> = {}
    for (const [k, v] of Object.entries(map)) {
      if (validKinds.has(k as SitePermissionKind) && (v === 'allow' || v === 'deny')) {
        entry[k as SitePermissionKind] = v
      }
    }
    if (Object.keys(entry).length > 0) cleanPerms[origin] = entry
  }
  s.sitePermissions = cleanPerms
  const rawProxy = r.proxy && typeof r.proxy === 'object' ? (r.proxy as Partial<ProxySettings>) : {}
  const pMode = rawProxy.mode
  const pProto = rawProxy.protocol
  s.proxy = {
    mode: pMode === 'system' || pMode === 'direct' || pMode === 'manual' || pMode === 'pac' ? pMode : DEFAULT_PROXY.mode,
    protocol: pProto === 'http' || pProto === 'https' || pProto === 'socks5' ? pProto : DEFAULT_PROXY.protocol,
    host: typeof rawProxy.host === 'string' ? rawProxy.host.trim() : '',
    port: typeof rawProxy.port === 'string' ? rawProxy.port.trim() : '',
    bypass: typeof rawProxy.bypass === 'string' ? rawProxy.bypass : DEFAULT_PROXY.bypass,
    pacUrl: typeof rawProxy.pacUrl === 'string' ? rawProxy.pacUrl.trim() : ''
  }
  if (s.passwordManager !== 'cooper' && s.passwordManager !== 'extension') {
    s.passwordManager = DEFAULT_SETTINGS.passwordManager
  }
  if (!Array.isArray(s.passwordNeverSaveHosts)) s.passwordNeverSaveHosts = []
  s.passwordNeverSaveHosts = [
    ...new Set(s.passwordNeverSaveHosts.map((h) => String(h).trim().toLowerCase().replace(/^\.+|\.+$/g, '')).filter(Boolean))
  ]
  const rawContact = r.contactProfile && typeof r.contactProfile === 'object' ? (r.contactProfile as Partial<ContactProfile>) : {}
  s.contactProfile = {
    fullName: typeof rawContact.fullName === 'string' ? rawContact.fullName : '',
    email: typeof rawContact.email === 'string' ? rawContact.email : '',
    phone: typeof rawContact.phone === 'string' ? rawContact.phone : '',
    street: typeof rawContact.street === 'string' ? rawContact.street : '',
    city: typeof rawContact.city === 'string' ? rawContact.city : '',
    postalCode: typeof rawContact.postalCode === 'string' ? rawContact.postalCode : '',
    country: typeof rawContact.country === 'string' ? rawContact.country : ''
  }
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

/** Settings that stay machine-local and are never overwritten by cross-device sync. */
export const LOCAL_ONLY_SETTINGS_KEYS = new Set<keyof Settings>([
  'downloadsDir',
  'askWhereToSave',
  'sidebarWidth',
  'proxy',
  'clearOnQuit'
])

/** Returns the subset of Settings safe to sync across machines. */
export function extractSyncedSettings(s: Settings): Partial<Settings> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(s)) {
    if (!LOCAL_ONLY_SETTINGS_KEYS.has(k as keyof Settings)) {
      out[k] = v
    }
  }
  return out as Partial<Settings>
}

/** Merges synced remote settings onto local settings while preserving local-only keys. */
export function mergeSyncedSettings(local: Settings, remote: Partial<Settings>): Settings {
  const merged: Record<string, unknown> = { ...local }
  for (const [k, v] of Object.entries(remote)) {
    if (!LOCAL_ONLY_SETTINGS_KEYS.has(k as keyof Settings)) {
      merged[k] = v
    }
  }
  return normalizeSettings(merged)
}
