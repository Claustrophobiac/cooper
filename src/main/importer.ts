import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SearchEngineId, SiteShortcut } from '../shared/settings'
import type { DetectedBrowserProfile, DetectedExtension, ImportedHistoryItem } from '../shared/types'

export interface ImportedLink {
  url: string
  title: string
}

export interface ImportedFolder {
  name: string
  links: ImportedLink[]
}

export interface ImportedBookmarkSet {
  pins: ImportedLink[]
  folders: ImportedFolder[]
}

export interface ImportedSearchData {
  searchEngine: SearchEngineId | null
  shortcuts: SiteShortcut[]
}

export interface BrowserImportPayload {
  browserName: string
  profileName: string
  bookmarks: ImportedBookmarkSet
  history: ImportedHistoryItem[]
  search: ImportedSearchData
  extensions: DetectedExtension[]
}

const WEBKIT_EPOCH_OFFSET_MS = 11644473600000
const MAX_HISTORY_IMPORT = 4000
const MAX_BOOKMARK_LINKS_PER_FOLDER = 250
const MAX_TOTAL_BOOKMARK_TRAILS = 600
const MAX_PIN_CANDIDATES = 8

/** Known password-manager Chrome Web Store IDs so Cooper can offer extension-mode handoff. */
const PASSWORD_MANAGER_EXT_IDS = new Set([
  'nngceckbapebfimnlniiiahkandclblb', // Bitwarden
  'ghmbeldphafepmbegfdlkpapadhbakde', // Proton Pass
  'hdokiejnpimakedhajhdlcegeplioahd', // LastPass
  'fdjamakpfbbddfjaooikfcpapjohcfmg', // Dashlane
  'bhghoamapcdpbohphigoooaddinpkbai', // Authenticator
  'oboonakemofpalcgghocfoadofidjkkk' // KeePassXC-Browser
])

/** Known Chrome Web Store extensions that require native messaging unsupported in Electron. */
const UNSUPPORTED_EXT_REASONS: Record<string, string> = {
  aeblfdkhhhdcdjpifhhbdiojplfjncoa: 'Needs 1Password desktop native messaging (not supported in Cooper).'
}

/** Component/internal extension IDs shipped with Chromium browsers to hide from users. */
const IGNORED_EXT_IDS = new Set([
  'nmmhkkegccagdldgiimedpiccmgmieda', // Chrome Web Store Payments
  'pkedcjkdefgpdelpbcmbmeomcjbeemfm', // Chrome Media Router
  'mhjfbmdgcfjbbpaeojofohoefgiehjai', // Chrome PDF Viewer
  'ghbmnnjooekpmoecnnnilnnbdlolhkhi', // Google Docs Offline
  'aapocclcgogkmnckokdopfmhonfmgoek', // Slides
  'aohghmighlieiainnegkcijnfilokake', // Docs
  'felcaaldnbdncclmgdcncolpebgiejap', // Sheets
  'pjkljhegncpnkpknbcohdijeoejaedia', // Gmail
  'blpcfgokakmgnkcojhhkbfbldkacnbeo', // YouTube
  'apdfllckaahabafndbhieahigkjlhalf' // Google Drive
])

/**
 * Ad and tracker blockers. Cooper blocks ads and trackers itself, so suggesting
 * these would only double up on filtering.
 */
const BUILT_IN_REPLACED_EXT_IDS = new Set([
  'cjpalhdlnbpafiamejdnhcphjbkeiagm', // uBlock Origin
  'ddkjiahejlhfcafbddmgiahcphecmpfh', // uBlock Origin Lite
  'gighmmpiobklfepjocnamgkkbiglidom', // AdBlock
  'cfhdojbkjhnklbpkdaagdccbbfldgpde', // Adblock Plus
  'bgnkhhnnamicmpeenaelnjfhikgbkllg', // AdGuard AdBlocker
  'mlomiejdfkolichcflejclcbmpeaniij', // Ghostery
  'pkehgijcmpdhfbdbbnkijodmdjhbjlgp' // Privacy Badger
])

interface BrowserDef {
  id: string
  name: string
  kind: 'chromium' | 'arc' | 'firefox'
  roots: (home: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => string[]
}

const BROWSER_DEFS: BrowserDef[] = [
  {
    id: 'arc',
    name: 'Arc',
    kind: 'arc',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Arc/User Data')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Packages/TheBrowserCompany.Arc_ttt1ap7aakyb4/LocalCache/Local/Arc/User Data')]
          : []
  },
  {
    id: 'chrome',
    name: 'Chrome',
    kind: 'chromium',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Google/Chrome')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Google/Chrome/User Data')]
          : [join(home, '.config/google-chrome')]
  },
  {
    id: 'dia',
    name: 'Dia',
    kind: 'chromium',
    roots: (home, platform) =>
      platform === 'darwin' ? [join(home, 'Library/Application Support/Dia/User Data')] : []
  },
  {
    id: 'helium',
    name: 'Helium',
    kind: 'chromium',
    roots: (home, platform) =>
      platform === 'darwin'
        ? [
            join(home, 'Library/Application Support/net.imput.helium'),
            join(home, 'Library/Application Support/Helium')
          ]
        : []
  },
  {
    id: 'brave',
    name: 'Brave',
    kind: 'chromium',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/BraveSoftware/Brave-Browser')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'BraveSoftware/Brave-Browser/User Data')]
          : [join(home, '.config/BraveSoftware/Brave-Browser')]
  },
  {
    id: 'edge',
    name: 'Edge',
    kind: 'chromium',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Microsoft Edge')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Microsoft/Edge/User Data')]
          : [join(home, '.config/microsoft-edge')]
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    kind: 'chromium',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Vivaldi')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Vivaldi/User Data')]
          : [join(home, '.config/vivaldi')]
  },
  {
    id: 'zen',
    name: 'Zen',
    kind: 'firefox',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/zen/Profiles')]
        : platform === 'win32'
          ? [join(env.APPDATA ?? join(home, 'AppData/Roaming'), 'zen/Profiles')]
          : [join(home, '.zen')]
  },
  {
    id: 'firefox',
    name: 'Firefox',
    kind: 'firefox',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Firefox/Profiles')]
        : platform === 'win32'
          ? [join(env.APPDATA ?? join(home, 'AppData/Roaming'), 'Mozilla/Firefox/Profiles')]
          : [join(home, '.mozilla/firefox')]
  }
]

/** True when a URL is a clean web page suitable for importing into Cooper. */
export function isImportableUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048) return false
  try {
    const u = new URL(trimmed)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function webkitMicrosToUnixMs(micros: number): number {
  if (!Number.isFinite(micros) || micros <= 0) return 0
  const ms = Math.round(micros / 1000 - WEBKIT_EPOCH_OFFSET_MS)
  return ms > 0 ? ms : 0
}

export function firefoxPrTimeToUnixMs(micros: number): number {
  if (!Number.isFinite(micros) || micros <= 0) return 0
  return Math.round(micros / 1000)
}

function readJsonSafe(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/**
 * Copies an SQLite database (plus WAL/SHM siblings if present) to a temporary folder
 * so we can read safely even while the source browser has the database locked.
 */
function withSqliteCopy<T>(dbPath: string, fn: (db: DatabaseSync) => T): T | null {
  if (!existsSync(dbPath)) return null
  const dir = mkdtempSync(join(tmpdir(), 'cooper-import-'))
  const copyPath = join(dir, 'data.sqlite')
  let db: DatabaseSync | null = null
  try {
    copyFileSync(dbPath, copyPath)
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${dbPath}${suffix}`
      if (existsSync(sidecar)) {
        try {
          copyFileSync(sidecar, `${copyPath}${suffix}`)
        } catch {
          /* best effort */
        }
      }
    }
    db = new DatabaseSync(copyPath, { readOnly: true })
    return fn(db)
  } catch {
    return null
  } finally {
    try {
      db?.close()
    } catch {
      /* ignore */
    }
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

/** Detects installed browsers and their usable profiles on this machine. */
export function detectInstalledBrowsers(opts?: {
  home?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
}): DetectedBrowserProfile[] {
  const home = opts?.home ?? homedir()
  const platform = opts?.platform ?? process.platform
  const env = opts?.env ?? process.env
  const results: DetectedBrowserProfile[] = []

  for (const def of BROWSER_DEFS) {
    const root = def.roots(home, platform, env).find((r) => isDir(r))
    if (!root) continue

    if (def.kind === 'firefox') {
      let entries: string[] = []
      try {
        entries = readdirSync(root)
      } catch {
        continue
      }
      for (const entry of entries) {
        const profilePath = join(root, entry)
        if (!isDir(profilePath)) continue
        const places = join(profilePath, 'places.sqlite')
        if (!existsSync(places)) continue
        const dot = entry.indexOf('.')
        const rawName = dot >= 0 ? entry.slice(dot + 1) : entry
        const profileName =
          rawName === 'default-release' || rawName === 'Default (release)' || rawName === 'default'
            ? 'Default'
            : rawName
        results.push({
          id: `${def.id}:${entry}`,
          browserId: def.id,
          browserName: def.name,
          profileName,
          profilePath,
          kind: 'firefox',
          capabilities: {
            bookmarks: true,
            pins: true,
            history: true,
            searchShortcuts: false,
            extensions: false
          }
        })
      }
      continue
    }

    // Chromium or Arc
    const localState = readJsonSafe(join(root, 'Local State')) as
      | { profile?: { info_cache?: Record<string, { name?: string; gaia_given_name?: string }> } }
      | null
    const infoCache = localState?.profile?.info_cache ?? {}
    const arcSidebarPath = def.kind === 'arc' ? join(root, '..', 'StorableSidebar.json') : null
    const hasArcSidebar = Boolean(arcSidebarPath && existsSync(arcSidebarPath))

    const candidateDirs = new Set<string>(['Default'])
    for (const key of Object.keys(infoCache)) candidateDirs.add(key)
    try {
      for (const name of readdirSync(root)) {
        if (name === 'Default' || /^Profile \d+$/.test(name)) candidateDirs.add(name)
      }
    } catch {
      /* ignore */
    }

    for (const dirName of [...candidateDirs].sort((a, b) => (a === 'Default' ? -1 : b === 'Default' ? 1 : a.localeCompare(b)))) {
      const profilePath = join(root, dirName)
      if (!isDir(profilePath)) continue
      const hasBookmarks = existsSync(join(profilePath, 'Bookmarks')) || hasArcSidebar
      const hasHistory = existsSync(join(profilePath, 'History'))
      const hasWebData = existsSync(join(profilePath, 'Web Data'))
      const hasExtensions = isDir(join(profilePath, 'Extensions'))
      if (!hasBookmarks && !hasHistory && !hasWebData) continue

      const cached = infoCache[dirName]
      const profileName = (cached?.name || cached?.gaia_given_name || (dirName === 'Default' ? 'Default' : dirName)).trim()

      results.push({
        id: `${def.id}:${dirName}`,
        browserId: def.id,
        browserName: def.name,
        profileName,
        profilePath,
        kind: def.kind,
        capabilities: {
          bookmarks: hasBookmarks,
          pins: hasBookmarks,
          history: hasHistory,
          searchShortcuts: hasWebData,
          extensions: hasExtensions
        }
      })
    }
  }

  return results
}

/** Parses Chromium's JSON Bookmarks file into pin candidates (Bookmarks Bar top items) and folders. */
export function parseChromiumBookmarks(raw: unknown): ImportedBookmarkSet {
  const pins: ImportedLink[] = []
  const folders: ImportedFolder[] = []
  const seenPinUrls = new Set<string>()
  const obj = raw as { roots?: Record<string, ChromiumBookmarkNode> } | null
  if (!obj?.roots || typeof obj.roots !== 'object') return { pins, folders }

  const walkFolder = (node: ChromiumBookmarkNode, prefix: string, isBarRoot: boolean) => {
    const children = Array.isArray(node.children) ? node.children : []
    const directLinks: ImportedLink[] = []
    for (const child of children) {
      if (!child || typeof child !== 'object') continue
      if (child.type === 'url' && typeof child.url === 'string' && isImportableUrl(child.url)) {
        const link: ImportedLink = { url: child.url.trim(), title: (child.name ?? '').trim() }
        if (isBarRoot && pins.length < MAX_PIN_CANDIDATES && !seenPinUrls.has(link.url)) {
          seenPinUrls.add(link.url)
          pins.push(link)
        }
        directLinks.push(link)
      } else if (child.type === 'folder') {
        const subName = (child.name ?? '').trim() || 'Bookmarks'
        const fullName = prefix ? `${prefix} / ${subName}` : subName
        walkFolder(child, fullName, false)
      }
    }
    if (directLinks.length > 0) {
      folders.push({
        name: prefix || 'Bookmarks',
        links: directLinks.slice(0, MAX_BOOKMARK_LINKS_PER_FOLDER)
      })
    }
  }

  const bar = obj.roots.bookmark_bar
  if (bar) walkFolder(bar, 'Bookmarks Bar', true)
  const other = obj.roots.other
  if (other) walkFolder(other, 'Other Bookmarks', false)
  const synced = obj.roots.synced
  if (synced) walkFolder(synced, 'Mobile Bookmarks', false)

  return { pins, folders }
}

interface ChromiumBookmarkNode {
  type?: string
  name?: string
  url?: string
  children?: ChromiumBookmarkNode[]
}

/**
 * Parses Arc's StorableSidebar.json into pins (Top Apps / Favorites) and folders (Spaces / Pinned Folders).
 * Arc stores items in alternating [id, object, id, object, ...] arrays inside sidebar.containers.
 */
export function parseArcSidebar(raw: unknown): ImportedBookmarkSet {
  const pins: ImportedLink[] = []
  const folders: ImportedFolder[] = []
  const seenPins = new Set<string>()

  const root = raw as {
    sidebar?: {
      containers?: Array<{
        items?: unknown[]
        spaces?: unknown[]
        topAppsContainerIDs?: unknown[]
      }>
    }
  } | null
  const containers = root?.sidebar?.containers
  if (!Array.isArray(containers)) return { pins, folders }

  const itemsById = new Map<string, ArcItem>()
  const spaceNameByContainer = new Map<string, string>()
  const topAppContainerIds = new Set<string>()

  for (const container of containers) {
    if (!container || typeof container !== 'object') continue
    if (Array.isArray(container.topAppsContainerIDs)) {
      for (const entry of container.topAppsContainerIDs) {
        if (typeof entry === 'string') topAppContainerIds.add(entry)
      }
    }
    if (Array.isArray(container.spaces)) {
      for (let i = 0; i < container.spaces.length; i++) {
        const sp = container.spaces[i] as {
          title?: string
          containerIDs?: unknown[]
        }
        if (!sp || typeof sp !== 'object') continue
        const title = (sp.title ?? '').trim() || 'Arc Space'
        if (Array.isArray(sp.containerIDs)) {
          for (const cid of sp.containerIDs) {
            if (typeof cid === 'string') spaceNameByContainer.set(cid, title)
          }
        }
      }
    }
    if (Array.isArray(container.items)) {
      for (let i = 0; i < container.items.length; i++) {
        const item = container.items[i] as ArcItem
        if (item && typeof item === 'object' && typeof item.id === 'string') {
          itemsById.set(item.id, item)
        }
      }
    }
  }

  const childrenByParent = new Map<string, ArcItem[]>()
  for (const item of itemsById.values()) {
    if (!item.parentID) continue
    let list = childrenByParent.get(item.parentID)
    if (!list) {
      list = []
      childrenByParent.set(item.parentID, list)
    }
    list.push(item)
  }

  const getTabLink = (item: ArcItem): ImportedLink | null => {
    const tab = item.data?.tab
    const url = tab?.savedURL || tab?.url
    if (!url || !isImportableUrl(url)) return null
    const title = (item.title || tab?.savedTitle || tab?.title || '').trim()
    return { url: url.trim(), title }
  }

  // Extract top apps (Arc favorites) as pins.
  for (const item of itemsById.values()) {
    if (item.parentID && topAppContainerIds.has(item.parentID)) {
      const link = getTabLink(item)
      if (link && pins.length < MAX_PIN_CANDIDATES && !seenPins.has(link.url)) {
        seenPins.add(link.url)
        pins.push(link)
      }
    }
  }

  // Extract folders and space pinned tabs.
  const folderBuckets = new Map<string, ImportedLink[]>()
  const addToBucket = (name: string, link: ImportedLink) => {
    let list = folderBuckets.get(name)
    if (!list) {
      list = []
      folderBuckets.set(name, list)
    }
    if (list.length < MAX_BOOKMARK_LINKS_PER_FOLDER && !list.some((x) => x.url === link.url)) {
      list.push(link)
    }
  }

  const walkArcNode = (item: ArcItem, folderName: string) => {
    const link = getTabLink(item)
    if (link) {
      addToBucket(folderName, link)
      return
    }
    const nextName = item.title?.trim() ? (folderName ? `${folderName} / ${item.title.trim()}` : item.title.trim()) : folderName
    const kids = childrenByParent.get(item.id) ?? []
    for (const child of kids) walkArcNode(child, nextName || 'Arc')
  }

  for (const item of itemsById.values()) {
    if (item.parentID && topAppContainerIds.has(item.parentID)) continue
    if (item.parentID && itemsById.has(item.parentID)) continue // handled via its parent
    const spaceName = (item.parentID && spaceNameByContainer.get(item.parentID)) || 'Arc'
    walkArcNode(item, spaceName)
  }

  for (const [name, links] of folderBuckets) {
    if (links.length > 0) folders.push({ name, links })
  }

  return { pins, folders }
}

interface ArcItem {
  id: string
  parentID?: string | null
  title?: string | null
  data?: {
    tab?: {
      savedURL?: string
      savedTitle?: string
      url?: string
      title?: string
    }
  }
}

/** Reads Chromium's History SQLite DB into Cooper's imported history format. */
export function readChromiumHistory(dbPath: string, browserName: string): ImportedHistoryItem[] {
  const rows = withSqliteCopy(dbPath, (db) => {
    return db
      .prepare(
        `SELECT url, title, visit_count, CAST(last_visit_time / 1000 AS INTEGER) AS last_visit_ms
         FROM urls
         WHERE hidden = 0 AND visit_count > 0
         ORDER BY last_visit_time DESC
         LIMIT ?`
      )
      .all(MAX_HISTORY_IMPORT) as Array<{
      url?: string
      title?: string
      visit_count?: number
      last_visit_ms?: number
    }>
  })
  if (!rows) return []

  const seen = new Set<string>()
  const out: ImportedHistoryItem[] = []
  for (const r of rows) {
    const url = (r.url ?? '').trim()
    if (!isImportableUrl(url) || seen.has(url)) continue
    seen.add(url)
    const rawMs = Number(r.last_visit_ms) || 0
    const unixMs = rawMs > WEBKIT_EPOCH_OFFSET_MS ? rawMs - WEBKIT_EPOCH_OFFSET_MS : Date.now()
    out.push({
      url,
      title: (r.title ?? '').trim(),
      visitCount: Math.max(1, Number(r.visit_count) || 1),
      lastVisitedAt: unixMs,
      source: browserName
    })
  }
  return out
}

/** Maps a search template URL to one of Cooper's built-in search engines if recognized. */
export function matchBuiltinSearchEngine(templateUrl: string): SearchEngineId | null {
  const lower = templateUrl.toLowerCase()
  if (lower.includes('google.com/search')) return 'google'
  if (lower.includes('duckduckgo.com')) return 'duckduckgo'
  if (lower.includes('bing.com/search')) return 'bing'
  if (lower.includes('kagi.com/search')) return 'kagi'
  if (lower.includes('search.brave.com')) return 'brave'
  if (lower.includes('ecosia.org/search')) return 'ecosia'
  return null
}

/** Converts Chromium keyword rows into a default search engine + Cooper site shortcuts. */
export function parseChromiumKeywordRows(
  rows: ReadonlyArray<{ short_name?: string; keyword?: string; url?: string; is_active?: number }>,
  defaultGuid?: string | null,
  guidByRow?: ReadonlyArray<string | null | undefined>
): ImportedSearchData {
  let searchEngine: SearchEngineId | null = null
  const shortcuts: SiteShortcut[] = []
  const seenKeywords = new Set<string>()

  rows.forEach((r, idx) => {
    const rawUrl = (r.url ?? '').trim()
    const rawKw = (r.keyword ?? '').trim().toLowerCase()
    const shortName = (r.short_name ?? '').trim()
    if (!rawUrl || !rawUrl.includes('{searchTerms}')) return

    if (defaultGuid && guidByRow?.[idx] === defaultGuid) {
      searchEngine = matchBuiltinSearchEngine(rawUrl)
    }

    // Keep clean, user-friendly short keywords (no domains with dots/spaces, 1-16 chars).
    if (!rawKw || rawKw.length > 16 || /\s/.test(rawKw) || rawKw.includes('.') || rawKw.startsWith('@')) return
    if (seenKeywords.has(rawKw)) return
    const converted = rawUrl.replace(/\{searchTerms\}/g, '%s')
    if (!isImportableUrl(converted.replace(/%s/g, 'test'))) return
    seenKeywords.add(rawKw)
    shortcuts.push({
      keyword: rawKw,
      name: shortName || rawKw,
      url: converted
    })
  })

  return { searchEngine, shortcuts: shortcuts.slice(0, 40) }
}

/** Reads Chromium's Web Data + Preferences for default search engine and custom site shortcuts. */
export function readChromiumSearchData(profilePath: string): ImportedSearchData {
  const prefs = readJsonSafe(join(profilePath, 'Preferences')) as
    | { default_search_provider_data?: { template_url_data?: { url?: string; sync_guid?: string } } }
    | null
  const prefDefaultUrl = prefs?.default_search_provider_data?.template_url_data?.url ?? ''
  const prefDefaultGuid = prefs?.default_search_provider_data?.template_url_data?.sync_guid ?? null
  let searchEngine = prefDefaultUrl ? matchBuiltinSearchEngine(prefDefaultUrl) : null

  const webDataPath = join(profilePath, 'Web Data')
  const rows = withSqliteCopy(webDataPath, (db) => {
    try {
      return db
        .prepare('SELECT short_name, keyword, url, sync_guid FROM keywords WHERE url LIKE ? LIMIT 200')
        .all('%{searchTerms}%') as Array<{
        short_name?: string
        keyword?: string
        url?: string
        sync_guid?: string
      }>
    } catch {
      return []
    }
  })

  if (!rows || rows.length === 0) return { searchEngine, shortcuts: [] }
  const parsed = parseChromiumKeywordRows(
    rows,
    prefDefaultGuid,
    rows.map((r) => r.sync_guid)
  )
  return {
    searchEngine: searchEngine ?? parsed.searchEngine,
    shortcuts: parsed.shortcuts
  }
}

function resolveExtensionMessage(extVersionDir: string, value: string, defaultLocale?: string): string {
  const match = /^__MSG_([A-Za-z0-9_@]+)__$/.exec(value.trim())
  if (!match) return value.trim()
  const key = match[1]
  const locales = [defaultLocale, 'en', 'en_US'].filter((l): l is string => Boolean(l))
  for (const loc of locales) {
    const messages = readJsonSafe(join(extVersionDir, '_locales', loc, 'messages.json')) as Record<
      string,
      { message?: string }
    > | null
    if (!messages) continue
    const hit =
      messages[key]?.message ??
      Object.entries(messages).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1]?.message
    if (hit) return hit.trim()
  }
  return value.trim()
}

/** Detects installed Chrome Web Store extensions in a Chromium profile. */
export function detectChromiumExtensions(profilePath: string, installedIds: ReadonlySet<string>): DetectedExtension[] {
  const extRoot = join(profilePath, 'Extensions')
  if (!isDir(extRoot)) return []

  const prefs = readJsonSafe(join(profilePath, 'Preferences')) as
    | { extensions?: { settings?: Record<string, { state?: number; location?: number }> } }
    | null
  const prefSettings = prefs?.extensions?.settings ?? {}

  let ids: string[] = []
  try {
    ids = readdirSync(extRoot)
  } catch {
    return []
  }

  const detected: DetectedExtension[] = []
  for (const id of ids) {
    if (!/^[a-p]{32}$/.test(id) || IGNORED_EXT_IDS.has(id) || BUILT_IN_REPLACED_EXT_IDS.has(id)) continue
    const setting = prefSettings[id]
    // Skip disabled (state === 0) or component/default locations (5 = component, 10 = external component).
    if (setting && (setting.state === 0 || setting.location === 5 || setting.location === 10)) continue

    const idDir = join(extRoot, id)
    if (!isDir(idDir)) continue
    let versions: string[] = []
    try {
      versions = readdirSync(idDir)
        .filter((v) => isDir(join(idDir, v)))
        .sort()
        .reverse()
    } catch {
      continue
    }
    const latestDir = versions[0] ? join(idDir, versions[0]) : null
    if (!latestDir) continue

    const manifest = readJsonSafe(join(latestDir, 'manifest.json')) as {
      name?: string
      version?: string
      default_locale?: string
    } | null
    if (!manifest?.name) continue

    const name = resolveExtensionMessage(latestDir, manifest.name, manifest.default_locale)
    if (!name || name.startsWith('__MSG_')) continue

    detected.push({
      id,
      name,
      version: manifest.version ?? '',
      storeUrl: `https://chromewebstore.google.com/detail/${id}`,
      installed: installedIds.has(id),
      passwordManager: PASSWORD_MANAGER_EXT_IDS.has(id) || undefined,
      unsupportedReason: UNSUPPORTED_EXT_REASONS[id]
    })
  }

  return detected.sort((a, b) => a.name.localeCompare(b.name))
}

/** Reads Firefox / Zen places.sqlite into bookmarks, pin candidates, and history. */
export function readFirefoxPlaces(
  dbPath: string,
  browserName: string
): { bookmarks: ImportedBookmarkSet; history: ImportedHistoryItem[] } {
  const empty = { bookmarks: { pins: [], folders: [] }, history: [] }
  const data = withSqliteCopy(dbPath, (db) => {
    const historyRows = db
      .prepare(
        `SELECT url, title, visit_count, CAST(last_visit_date / 1000 AS INTEGER) AS last_visit_ms
         FROM moz_places
         WHERE hidden = 0 AND visit_count > 0 AND url LIKE 'http%'
         ORDER BY last_visit_date DESC
         LIMIT ?`
      )
      .all(MAX_HISTORY_IMPORT) as Array<{
      url?: string
      title?: string
      visit_count?: number
      last_visit_ms?: number
    }>

    const bookmarkRows = db
      .prepare(
        `SELECT b.id, b.type, b.parent, b.title, b.guid, p.url
         FROM moz_bookmarks b
         LEFT JOIN moz_places p ON b.fk = p.id
         ORDER BY b.parent ASC, b.position ASC`
      )
      .all() as Array<{
      id: number
      type: number
      parent: number
      title?: string | null
      guid?: string | null
      url?: string | null
    }>

    return { historyRows, bookmarkRows }
  })
  if (!data) return empty

  const seenHist = new Set<string>()
  const history: ImportedHistoryItem[] = []
  for (const r of data.historyRows) {
    const url = (r.url ?? '').trim()
    if (!isImportableUrl(url) || seenHist.has(url)) continue
    seenHist.add(url)
    history.push({
      url,
      title: (r.title ?? '').trim(),
      visitCount: Math.max(1, Number(r.visit_count) || 1),
      lastVisitedAt: Number(r.last_visit_ms) || Date.now(),
      source: browserName
    })
  }

  const byId = new Map<number, (typeof data.bookmarkRows)[number]>()
  const children = new Map<number, (typeof data.bookmarkRows)[number][]>()
  for (const row of data.bookmarkRows) {
    byId.set(row.id, row)
    let list = children.get(row.parent)
    if (!list) {
      list = []
      children.set(row.parent, list)
    }
    list.push(row)
  }

  const pins: ImportedLink[] = []
  const seenPins = new Set<string>()
  const folders: ImportedFolder[] = []

  const walk = (folderId: number, prefix: string, isToolbar: boolean) => {
    const kids = children.get(folderId) ?? []
    const direct: ImportedLink[] = []
    for (const k of kids) {
      if (k.type === 1 && k.url && isImportableUrl(k.url)) {
        const link: ImportedLink = { url: k.url.trim(), title: (k.title ?? '').trim() }
        if (isToolbar && pins.length < MAX_PIN_CANDIDATES && !seenPins.has(link.url)) {
          seenPins.add(link.url)
          pins.push(link)
        }
        direct.push(link)
      } else if (k.type === 2) {
        const name = (k.title ?? '').trim() || 'Bookmarks'
        walk(k.id, prefix ? `${prefix} / ${name}` : name, false)
      }
    }
    if (direct.length > 0) {
      folders.push({ name: prefix || 'Bookmarks', links: direct.slice(0, MAX_BOOKMARK_LINKS_PER_FOLDER) })
    }
  }

  for (const row of data.bookmarkRows) {
    if (row.guid === 'toolbar_____') walk(row.id, 'Bookmarks Toolbar', true)
    else if (row.guid === 'menu________') walk(row.id, 'Bookmarks Menu', false)
    else if (row.guid === 'unfiled_____') walk(row.id, 'Other Bookmarks', false)
  }

  return { bookmarks: { pins, folders }, history }
}

function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
}

/** Parses a standard Netscape Bookmarks HTML file (Safari, Chrome, Firefox, Cooper export). */
export function parseNetscapeBookmarksHtml(html: string): ImportedBookmarkSet {
  const pins: ImportedLink[] = []
  const seenPins = new Set<string>()
  const folderBuckets = new Map<string, ImportedLink[]>()
  const stack: { name: string; isToolbar: boolean }[] = []
  let pendingHeading: { name: string; isToolbar: boolean } | null = null

  const tokenRe = /<(\/?)(dl|h3|a)\b([^>]*)>([^<]*)/gi
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(html)) !== null) {
    const closing = m[1] === '/'
    const tag = m[2].toLowerCase()
    const attrs = m[3] ?? ''
    const text = unescapeHtml((m[4] ?? '').trim())

    if (tag === 'h3' && !closing) {
      const isToolbar = /PERSONAL_TOOLBAR_FOLDER\s*=\s*"?true"?/i.test(attrs) || /^favorites$|^bookmarks bar$/i.test(text)
      pendingHeading = { name: text || 'Bookmarks', isToolbar }
    } else if (tag === 'dl' && !closing) {
      if (pendingHeading) {
        stack.push(pendingHeading)
        pendingHeading = null
      } else {
        stack.push({ name: '', isToolbar: false })
      }
    } else if (tag === 'dl' && closing) {
      stack.pop()
    } else if (tag === 'a' && !closing) {
      const hrefMatch = /HREF\s*=\s*"([^"]+)"/i.exec(attrs) ?? /HREF\s*=\s*'([^']+)'/i.exec(attrs)
      const url = hrefMatch ? unescapeHtml(hrefMatch[1]).trim() : ''
      if (!isImportableUrl(url)) continue
      const link: ImportedLink = { url, title: text }
      const names = stack.map((s) => s.name).filter(Boolean)
      const folderName = names.join(' / ') || 'Imported Bookmarks'
      const top = stack.at(-1)
      if (top?.isToolbar && pins.length < MAX_PIN_CANDIDATES && !seenPins.has(url)) {
        seenPins.add(url)
        pins.push(link)
      }
      let bucket = folderBuckets.get(folderName)
      if (!bucket) {
        bucket = []
        folderBuckets.set(folderName, bucket)
      }
      if (bucket.length < MAX_BOOKMARK_LINKS_PER_FOLDER && !bucket.some((x) => x.url === url)) {
        bucket.push(link)
      }
    }
  }

  const folders: ImportedFolder[] = []
  for (const [name, links] of folderBuckets) {
    if (links.length > 0) folders.push({ name, links })
  }
  return { pins, folders }
}

/** Parses Cooper's own JSON history export format (`formatHistoryJson`). */
export function parseCooperHistoryJson(raw: unknown): {
  bookmarks: ImportedBookmarkSet
  history: ImportedHistoryItem[]
} {
  const obj = raw as {
    spaces?: Array<{
      name?: string
      trails?: Array<{
        title?: string
        pages?: Array<{ url?: string; title?: string; visitedAt?: number; createdAt?: number }>
      }>
    }>
  } | null
  const folders: ImportedFolder[] = []
  const history: ImportedHistoryItem[] = []
  const seenHist = new Set<string>()

  if (!Array.isArray(obj?.spaces)) return { bookmarks: { pins: [], folders: [] }, history: [] }

  for (const sp of obj.spaces) {
    const spaceName = (sp.name ?? '').trim() || 'Imported'
    const links: ImportedLink[] = []
    for (const tr of sp.trails ?? []) {
      for (const p of tr.pages ?? []) {
        const url = (p.url ?? '').trim()
        if (!isImportableUrl(url)) continue
        const title = (p.title ?? '').trim()
        if (links.length < MAX_BOOKMARK_LINKS_PER_FOLDER && !links.some((x) => x.url === url)) {
          links.push({ url, title })
        }
        if (!seenHist.has(url)) {
          seenHist.add(url)
          history.push({
            url,
            title,
            visitCount: 1,
            lastVisitedAt: Number(p.visitedAt) || Number(p.createdAt) || Date.now(),
            source: 'Cooper'
          })
        }
      }
    }
    if (links.length > 0) folders.push({ name: spaceName, links })
  }

  return { bookmarks: { pins: [], folders }, history }
}

interface SafariPlistNode {
  WebBookmarkType?: string
  Title?: string
  URLString?: string
  URIDictionary?: { title?: string }
  Children?: SafariPlistNode[]
}

/** Parses JSON-converted Safari Bookmarks.plist data into pins and folders. */
export function parseSafariBookmarksJson(raw: unknown): ImportedBookmarkSet {
  const pins: ImportedLink[] = []
  const seenPins = new Set<string>()
  const folders: ImportedFolder[] = []

  const walk = (node: SafariPlistNode, prefix: string, isFavorites: boolean) => {
    const children = Array.isArray(node.Children) ? node.Children : []
    const direct: ImportedLink[] = []
    for (const child of children) {
      if (!child || typeof child !== 'object') continue
      if (child.WebBookmarkType === 'WebBookmarkTypeLeaf' && child.URLString && isImportableUrl(child.URLString)) {
        const link: ImportedLink = {
          url: child.URLString.trim(),
          title: (child.URIDictionary?.title || child.Title || '').trim()
        }
        if (isFavorites && pins.length < MAX_PIN_CANDIDATES && !seenPins.has(link.url)) {
          seenPins.add(link.url)
          pins.push(link)
        }
        direct.push(link)
      } else if (child.WebBookmarkType === 'WebBookmarkTypeList') {
        const rawTitle = (child.Title ?? '').trim()
        if (rawTitle === 'History' || rawTitle === 'com.apple.ReadingList') continue
        const cleanTitle = rawTitle === 'BookmarksBar' ? 'Favorites' : rawTitle === 'BookmarksMenu' ? 'Bookmarks Menu' : rawTitle
        const fav = isFavorites || rawTitle === 'BookmarksBar'
        walk(child, prefix ? `${prefix} / ${cleanTitle}` : cleanTitle, fav)
      }
    }
    if (direct.length > 0) {
      folders.push({ name: prefix || 'Safari Bookmarks', links: direct.slice(0, MAX_BOOKMARK_LINKS_PER_FOLDER) })
    }
  }

  if (raw && typeof raw === 'object') {
    walk(raw as SafariPlistNode, '', false)
  }
  return { pins, folders }
}

/** Reads a macOS Safari Bookmarks.plist selected by the user via `plutil`. */
export function readSafariBookmarksPlist(filePath: string): ImportedBookmarkSet {
  if (process.platform !== 'darwin') return { pins: [], folders: [] }
  try {
    const jsonText = execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', filePath], {
      encoding: 'utf8',
      maxBuffer: 24 * 1024 * 1024
    })
    return parseSafariBookmarksJson(JSON.parse(jsonText))
  } catch {
    return { pins: [], folders: [] }
  }
}

/** Reads all requested data from a detected browser profile without modifying the source browser. */
export function extractBrowserProfile(
  profile: DetectedBrowserProfile,
  opts: {
    bookmarks: boolean
    pins: boolean
    history: boolean
    searchShortcuts: boolean
    installedExtensionIds: ReadonlySet<string>
  }
): BrowserImportPayload {
  let bookmarks: ImportedBookmarkSet = { pins: [], folders: [] }
  let history: ImportedHistoryItem[] = []
  let search: ImportedSearchData = { searchEngine: null, shortcuts: [] }
  let extensions: DetectedExtension[] = []

  if (profile.kind === 'firefox') {
    const places = readFirefoxPlaces(join(profile.profilePath, 'places.sqlite'), profile.browserName)
    if (opts.bookmarks || opts.pins) {
      bookmarks = {
        pins: opts.pins ? places.bookmarks.pins : [],
        folders: opts.bookmarks ? places.bookmarks.folders : []
      }
    }
    if (opts.history) history = places.history
  } else {
    if (opts.bookmarks || opts.pins) {
      const arcSidebarPath = profile.kind === 'arc' ? join(profile.profilePath, '..', '..', 'StorableSidebar.json') : null
      const arcData = arcSidebarPath && existsSync(arcSidebarPath) ? parseArcSidebar(readJsonSafe(arcSidebarPath)) : null
      const chromeData = parseChromiumBookmarks(readJsonSafe(join(profile.profilePath, 'Bookmarks')))
      const mergedPins = [...(arcData?.pins ?? []), ...chromeData.pins].filter(
        (item, idx, arr) => arr.findIndex((x) => x.url === item.url) === idx
      )
      const mergedFolders = [...(arcData?.folders ?? []), ...chromeData.folders]
      bookmarks = {
        pins: opts.pins ? mergedPins.slice(0, MAX_PIN_CANDIDATES) : [],
        folders: opts.bookmarks ? mergedFolders : []
      }
    }
    if (opts.history) {
      history = readChromiumHistory(join(profile.profilePath, 'History'), profile.browserName)
    }
    if (opts.searchShortcuts) {
      search = readChromiumSearchData(profile.profilePath)
    }
    extensions = detectChromiumExtensions(profile.profilePath, opts.installedExtensionIds)
  }

  return {
    browserName: profile.browserName,
    profileName: profile.profileName,
    bookmarks,
    history,
    search,
    extensions
  }
}

export { MAX_TOTAL_BOOKMARK_TRAILS }
