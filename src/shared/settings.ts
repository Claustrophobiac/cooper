export const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
} as const

export type SearchEngineId = keyof typeof SEARCH_ENGINES

export interface Settings {
  searchEngine: SearchEngineId
  /** Space that links from other apps open in; null = whichever is active. */
  externalLinksSpaceId: string | null
  /** Extra hosts treated as sign-in pages (detours), e.g. "sso.acme.com". */
  signInHosts: string[]
  /** Empty = the system Downloads folder. */
  downloadsDir: string
  askWhereToSave: boolean
  /** Built-in ad and tracker blocking. */
  adBlock: boolean
  sidebarWidth: number
  /** Zoom level per hostname (Chromium zoom levels; 0 = 100%). */
  zoom: Record<string, number>
}

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'google',
  externalLinksSpaceId: null,
  signInHosts: [],
  downloadsDir: '',
  askWhereToSave: false,
  adBlock: true,
  sidebarWidth: 280,
  zoom: {}
}

export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 420

/** Fills in anything missing or malformed from an older/edited settings blob. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  const s = { ...DEFAULT_SETTINGS, ...r }
  if (!(s.searchEngine in SEARCH_ENGINES)) s.searchEngine = DEFAULT_SETTINGS.searchEngine
  if (!Array.isArray(s.signInHosts)) s.signInHosts = []
  s.signInHosts = s.signInHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean)
  if (typeof s.sidebarWidth !== 'number' || !Number.isFinite(s.sidebarWidth)) s.sidebarWidth = 280
  s.sidebarWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(s.sidebarWidth)))
  if (!s.zoom || typeof s.zoom !== 'object') s.zoom = {}
  return s
}
