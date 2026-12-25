import { execFile, execFileSync } from 'node:child_process'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { SearchEngineId, SiteShortcut } from '../shared/settings'
import type { DetectedBrowserProfile, DetectedExtension, ImportedHistoryItem } from '../shared/types'
import type { ImportedPasswordEntry } from './passwords-logic'

const execFileAsync = promisify(execFile)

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

export interface ImportedOpenTabGroup {
  name: string
  collapsed: boolean
  links: ImportedLink[]
}

export interface ImportedOpenTabs {
  /** Ungrouped open tabs in window and tab-strip order. */
  tabs: ImportedLink[]
  /** Open tab groups (recreated as folders containing their tabs). */
  groups: ImportedOpenTabGroup[]
}

export interface BrowserImportPayload {
  browserName: string
  profileName: string
  openTabs: ImportedOpenTabs
  bookmarks: ImportedBookmarkSet
  history: ImportedHistoryItem[]
  search: ImportedSearchData
  passwords: ImportedPasswordEntry[]
  passwordsNote?: string
  extensions: DetectedExtension[]
}

const WEBKIT_EPOCH_OFFSET_MS = 11644473600000
const MAX_HISTORY_IMPORT = 4000
const MAX_OPEN_TABS_IMPORT = 150
const MAX_BOOKMARK_LINKS_PER_FOLDER = 250
const MAX_TOTAL_BOOKMARK_PATHS = 600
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
  keychainService?: string
  keychainAccount?: string
  linuxApp?: string
  roots: (home: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => string[]
}

function linuxConfigDir(home: string, env: NodeJS.ProcessEnv): string {
  return env.XDG_CONFIG_HOME?.trim() || join(home, '.config')
}

const BROWSER_DEFS: BrowserDef[] = [
  {
    id: 'arc',
    name: 'Arc',
    kind: 'arc',
    keychainService: 'Arc Safe Storage',
    keychainAccount: 'Arc',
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
    keychainService: 'Chrome Safe Storage',
    keychainAccount: 'Chrome',
    linuxApp: 'chrome',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Google/Chrome')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Google/Chrome/User Data')]
          : [
              join(linuxConfigDir(home, env), 'google-chrome'),
              join(home, '.var/app/com.google.Chrome/config/google-chrome')
            ]
  },
  {
    id: 'chromium',
    name: 'Chromium',
    kind: 'chromium',
    keychainService: 'Chromium Safe Storage',
    keychainAccount: 'Chromium',
    linuxApp: 'chromium',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Chromium')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Chromium/User Data')]
          : [
              join(linuxConfigDir(home, env), 'chromium'),
              join(home, 'snap/chromium/common/chromium'),
              join(home, '.var/app/org.chromium.Chromium/config/chromium')
            ]
  },
  {
    id: 'dia',
    name: 'Dia',
    kind: 'chromium',
    keychainService: 'Dia Safe Storage',
    keychainAccount: 'Dia',
    roots: (home, platform) =>
      platform === 'darwin' ? [join(home, 'Library/Application Support/Dia/User Data')] : []
  },
  {
    id: 'helium',
    name: 'Helium',
    kind: 'chromium',
    keychainService: 'Helium Safe Storage',
    keychainAccount: 'Helium',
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
    keychainService: 'Brave Safe Storage',
    keychainAccount: 'Brave',
    linuxApp: 'brave',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/BraveSoftware/Brave-Browser')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'BraveSoftware/Brave-Browser/User Data')]
          : [
              join(linuxConfigDir(home, env), 'BraveSoftware/Brave-Browser'),
              join(home, 'snap/brave/current/.config/BraveSoftware/Brave-Browser'),
              join(home, '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser')
            ]
  },
  {
    id: 'edge',
    name: 'Edge',
    kind: 'chromium',
    keychainService: 'Microsoft Edge Safe Storage',
    keychainAccount: 'Microsoft Edge',
    linuxApp: 'microsoft-edge',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Microsoft Edge')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Microsoft/Edge/User Data')]
          : [
              join(linuxConfigDir(home, env), 'microsoft-edge'),
              join(home, '.var/app/com.microsoft.Edge/config/microsoft-edge')
            ]
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    kind: 'chromium',
    keychainService: 'Vivaldi Safe Storage',
    keychainAccount: 'Vivaldi',
    linuxApp: 'vivaldi',
    roots: (home, platform, env) =>
      platform === 'darwin'
        ? [join(home, 'Library/Application Support/Vivaldi')]
        : platform === 'win32'
          ? [join(env.LOCALAPPDATA ?? join(home, 'AppData/Local'), 'Vivaldi/User Data')]
          : [
              join(linuxConfigDir(home, env), 'vivaldi'),
              join(home, '.var/app/com.vivaldi.Vivaldi/config/vivaldi')
            ]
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
          : [join(home, '.zen'), join(home, '.var/app/app.zen_browser.zen/.zen')]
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
          : [
              join(home, '.mozilla/firefox'),
              join(home, 'snap/firefox/common/.mozilla/firefox'),
              join(home, '.var/app/org.mozilla.firefox/.mozilla/firefox')
            ]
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
        const hasOpenTabs = findFirefoxSessionFile(profilePath) !== null
        results.push({
          id: `${def.id}:${entry}`,
          browserId: def.id,
          browserName: def.name,
          profileName,
          profilePath,
          kind: 'firefox',
          capabilities: {
            openTabs: hasOpenTabs,
            bookmarks: true,
            pins: true,
            history: true,
            searchShortcuts: false,
            passwords: false,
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
      const hasOpenTabs = findChromiumSessionFiles(profilePath).length > 0
      const hasBookmarks = existsSync(join(profilePath, 'Bookmarks')) || hasArcSidebar
      const hasHistory = existsSync(join(profilePath, 'History'))
      const hasWebData = existsSync(join(profilePath, 'Web Data'))
      const hasPasswords = hasChromiumPasswordStore(profilePath)
      const hasExtensions = isDir(join(profilePath, 'Extensions'))
      if (!hasOpenTabs && !hasBookmarks && !hasHistory && !hasWebData && !hasPasswords) continue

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
          openTabs: hasOpenTabs,
          bookmarks: hasBookmarks,
          pins: hasBookmarks,
          history: hasHistory,
          searchShortcuts: hasWebData,
          passwords: hasPasswords,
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
  type ArchivePath = {
    pages?: Array<{ url?: string; title?: string; visitedAt?: number | string; createdAt?: number | string }>
  }
  type Profile = { name?: string; paths?: ArchivePath[]; trails?: ArchivePath[] }
  const obj = raw as { profiles?: Profile[]; spaces?: Profile[] } | null
  const profiles = obj?.profiles ?? obj?.spaces
  const timestamp = (value: number | string | undefined) =>
    Number(value) || (typeof value === 'string' ? Date.parse(value) : 0)
  const folders: ImportedFolder[] = []
  const history: ImportedHistoryItem[] = []
  const seenHist = new Set<string>()

  if (!Array.isArray(profiles)) return { bookmarks: { pins: [], folders: [] }, history: [] }

  for (const sp of profiles) {
    const spaceName = (sp.name ?? '').trim() || 'Imported'
    const links: ImportedLink[] = []
    for (const path of sp.paths ?? sp.trails ?? []) {
      for (const p of path.pages ?? []) {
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
            lastVisitedAt: timestamp(p.visitedAt) || timestamp(p.createdAt) || Date.now(),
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

const CHROMIUM_MAC_IV = Buffer.alloc(16, 0x20)
const CHROMIUM_SALT = 'saltysalt'

function align4(n: number): number {
  return (n + 3) & ~3
}

const TAB_GROUP_COLOR_NAMES = [
  'Grey Group',
  'Blue Group',
  'Red Group',
  'Yellow Group',
  'Green Group',
  'Pink Group',
  'Purple Group',
  'Cyan Group',
  'Orange Group'
]

/**
 * Parses a Chromium / Edge SNSS session file (`Sessions/Session_<timestamp>`,
 * `Current Session`, or `Last Session`) and returns the currently open web tabs
 * plus any open tab groups (folders) in window and tab-strip order.
 */
export function parseChromiumSessionBuffer(raw: Uint8Array): ImportedOpenTabs {
  const empty: ImportedOpenTabs = { tabs: [], groups: [] }
  if (raw.length < 8) return empty
  // 'SNSS' magic header
  if (raw[0] !== 0x53 || raw[1] !== 0x4e || raw[2] !== 0x53 || raw[3] !== 0x53) return empty
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const version = view.getUint32(4, true)
  if (version < 1 || version > 10) return empty

  interface SnssTab {
    id: number
    windowId: number | null
    indexInWindow: number | null
    pinned: boolean
    groupKey: string | null
    selectedNavIndex: number | null
    navigations: Map<number, ImportedLink>
  }

  interface SnssTabGroupMeta {
    title: string
    color: number
    collapsed: boolean
  }

  const tabs = new Map<number, SnssTab>()
  const tabGroups = new Map<string, SnssTabGroupMeta>()
  const closedTabs = new Set<number>()
  const closedWindows = new Set<number>()
  const windowOrder = new Map<number, number>()
  let nextWindowOrder = 0

  const getTab = (tabId: number): SnssTab => {
    let t = tabs.get(tabId)
    if (!t) {
      t = {
        id: tabId,
        windowId: null,
        indexInWindow: null,
        pinned: false,
        groupKey: null,
        selectedNavIndex: null,
        navigations: new Map()
      }
      tabs.set(tabId, t)
    }
    return t
  }

  let offset = 8
  while (offset + 2 <= raw.length) {
    const size = view.getUint16(offset, true)
    offset += 2
    if (size === 0 || offset + size > raw.length) break
    const cmdId = raw[offset]
    const payload = raw.subarray(offset + 1, offset + size)
    offset += size
    const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)

    switch (cmdId) {
      case 0: {
        // kCommandSetTabWindow: { window_id: int32, tab_id: int32 }
        if (payload.length < 8) break
        const windowId = pv.getInt32(0, true)
        const tabId = pv.getInt32(4, true)
        const tab = getTab(tabId)
        tab.windowId = windowId
        closedTabs.delete(tabId)
        closedWindows.delete(windowId)
        if (!windowOrder.has(windowId)) windowOrder.set(windowId, nextWindowOrder++)
        break
      }
      case 2: {
        // kCommandSetTabIndexInWindow: { tab_id: int32, index: int32 }
        if (payload.length < 8) break
        const tabId = pv.getInt32(0, true)
        const index = pv.getInt32(4, true)
        getTab(tabId).indexInWindow = index
        break
      }
      case 5: {
        // kCommandTabNavigationPathPrunedFromBack: { tab_id: int32, index: int32 }
        if (payload.length < 8) break
        const tabId = pv.getInt32(0, true)
        const pruneFrom = pv.getInt32(4, true)
        const tab = tabs.get(tabId)
        if (tab) {
          for (const k of [...tab.navigations.keys()]) {
            if (k >= pruneFrom) tab.navigations.delete(k)
          }
        }
        break
      }
      case 6: {
        // kCommandUpdateTabNavigation: base::Pickle { payload_size, tab_id, index, url, title, ... }
        if (payload.length < 20) break
        let p = 4 // skip 4-byte Pickle header
        const tabId = pv.getInt32(p, true)
        p += 4
        const navIndex = pv.getInt32(p, true)
        p += 4
        const urlLen = pv.getUint32(p, true)
        p += 4
        if (urlLen > payload.length - p) break
        const url = Buffer.from(payload.buffer, payload.byteOffset + p, urlLen).toString('utf8').trim()
        p += align4(urlLen)
        let title = ''
        if (p + 4 <= payload.length) {
          const titleChars = pv.getUint32(p, true)
          p += 4
          const titleBytes = titleChars * 2
          if (titleBytes <= payload.length - p) {
            title = Buffer.from(payload.buffer, payload.byteOffset + p, titleBytes).toString('utf16le').trim()
          }
        }
        getTab(tabId).navigations.set(navIndex, { url, title })
        break
      }
      case 7: {
        // kCommandSetSelectedNavigationIndex: { tab_id: int32, index: int32 }
        if (payload.length < 8) break
        const tabId = pv.getInt32(0, true)
        const index = pv.getInt32(4, true)
        getTab(tabId).selectedNavIndex = index
        break
      }
      case 11: {
        // kCommandTabNavigationPathPrunedFromFront: { tab_id: int32, count: int32 }
        if (payload.length < 8) break
        const tabId = pv.getInt32(0, true)
        const count = pv.getInt32(4, true)
        const tab = tabs.get(tabId)
        if (tab && count > 0) {
          const shifted = new Map<number, ImportedLink>()
          for (const [k, v] of tab.navigations) {
            if (k >= count) shifted.set(k - count, v)
          }
          tab.navigations = shifted
          if (tab.selectedNavIndex !== null) {
            tab.selectedNavIndex = Math.max(0, tab.selectedNavIndex - count)
          }
        }
        break
      }
      case 12: {
        // kCommandSetPinnedState: { tab_id: int32, pinned: uint8 }
        if (payload.length < 5) break
        const tabId = pv.getInt32(0, true)
        getTab(tabId).pinned = payload[4] !== 0
        break
      }
      case 16: {
        // kCommandTabClosed: { tab_id: int32, close_time: int64 }
        if (payload.length < 4) break
        closedTabs.add(pv.getInt32(0, true))
        break
      }
      case 17: {
        // kCommandWindowClosed: { window_id: int32, close_time: int64 }
        if (payload.length < 4) break
        closedWindows.add(pv.getInt32(0, true))
        break
      }
      case 25: {
        // kCommandSetTabGroup: TabGroupPayload { int32 tab_id, [pad4], uint64 id_high, uint64 id_low, bool has_group }
        if (payload.length >= 32) {
          const tabId = pv.getInt32(0, true)
          const high = pv.getBigUint64(8, true)
          const low = pv.getBigUint64(16, true)
          const hasGroup = payload[24] !== 0
          getTab(tabId).groupKey =
            hasGroup && (high !== 0n || low !== 0n) ? `${high.toString(16)}:${low.toString(16)}` : null
        } else if (payload.length >= 21) {
          const tabId = pv.getInt32(0, true)
          const high = pv.getBigUint64(4, true)
          const low = pv.getBigUint64(12, true)
          const hasGroup = payload[20] !== 0
          getTab(tabId).groupKey =
            hasGroup && (high !== 0n || low !== 0n) ? `${high.toString(16)}:${low.toString(16)}` : null
        }
        break
      }
      case 27: {
        // kCommandSetTabGroupMetadata2: base::Pickle { uint64 high, uint64 low, string16 title, uint32 color, [bool collapsed], ... }
        if (payload.length < 24) break
        let p = 4 // skip 4-byte Pickle header
        const high = pv.getBigUint64(p, true)
        p += 8
        const low = pv.getBigUint64(p, true)
        p += 8
        const titleChars = pv.getUint32(p, true)
        p += 4
        const titleBytes = titleChars * 2
        if (titleBytes > payload.length - p) break
        const title = Buffer.from(payload.buffer, payload.byteOffset + p, titleBytes).toString('utf16le').trim()
        p += align4(titleBytes)
        const color = p + 4 <= payload.length ? pv.getUint32(p, true) : 0
        p += 4
        const collapsed = p + 4 <= payload.length ? pv.getInt32(p, true) !== 0 : false
        tabGroups.set(`${high.toString(16)}:${low.toString(16)}`, { title, color, collapsed })
        break
      }
      default:
        break
    }
  }

  const openTabs = [...tabs.values()]
    .filter((t) => !closedTabs.has(t.id) && t.windowId !== null && !closedWindows.has(t.windowId))
    .sort((a, b) => {
      const winA = windowOrder.get(a.windowId!) ?? Number.MAX_SAFE_INTEGER
      const winB = windowOrder.get(b.windowId!) ?? Number.MAX_SAFE_INTEGER
      if (winA !== winB) return winA - winB
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      const idxA = a.indexInWindow ?? Number.MAX_SAFE_INTEGER
      const idxB = b.indexInWindow ?? Number.MAX_SAFE_INTEGER
      if (idxA !== idxB) return idxA - idxB
      return a.id - b.id
    })

  const seen = new Set<string>()
  const ungrouped: ImportedLink[] = []
  const groupBuckets = new Map<string, ImportedOpenTabGroup>()
  let totalCount = 0

  for (const tab of openTabs) {
    if (totalCount >= MAX_OPEN_TABS_IMPORT) break
    let entry: ImportedLink | undefined =
      tab.selectedNavIndex !== null ? tab.navigations.get(tab.selectedNavIndex) : undefined
    if (!entry && tab.navigations.size > 0) {
      let maxIdx = -Infinity
      for (const [idx, nav] of tab.navigations) {
        if (idx > maxIdx) {
          maxIdx = idx
          entry = nav
        }
      }
    }
    if (!entry || !isImportableUrl(entry.url) || seen.has(entry.url)) continue
    seen.add(entry.url)
    totalCount++

    if (tab.groupKey) {
      let bucket = groupBuckets.get(tab.groupKey)
      if (!bucket) {
        const meta = tabGroups.get(tab.groupKey)
        const fallbackName = (meta && TAB_GROUP_COLOR_NAMES[meta.color]) || 'Tab Group'
        bucket = {
          name: meta?.title || fallbackName,
          collapsed: Boolean(meta?.collapsed),
          links: []
        }
        groupBuckets.set(tab.groupKey, bucket)
      }
      bucket.links.push(entry)
    } else {
      ungrouped.push(entry)
    }
  }
  return { tabs: ungrouped, groups: [...groupBuckets.values()] }
}

/** Finds Chromium / Edge SNSS session files for a profile, newest first. */
export function findChromiumSessionFiles(profilePath: string): string[] {
  const candidates: Array<{ path: string; order: bigint; mtime: number }> = []
  const sessionsDir = join(profilePath, 'Sessions')
  if (isDir(sessionsDir)) {
    try {
      for (const name of readdirSync(sessionsDir)) {
        const match = /^Session_(\d+)$/.exec(name)
        if (!match) continue
        const full = join(sessionsDir, name)
        try {
          const st = statSync(full)
          if (!st.isFile() || st.size < 8) continue
          candidates.push({ path: full, order: BigInt(match[1]), mtime: st.mtimeMs })
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
  }
  candidates.sort((a, b) => (a.order !== b.order ? (b.order > a.order ? 1 : -1) : b.mtime - a.mtime))

  const files = candidates.map((c) => c.path)
  for (const legacy of ['Current Session', 'Last Session']) {
    const full = join(profilePath, legacy)
    if (existsSync(full)) files.push(full)
  }
  return files
}

/** Reads open tabs (and tab groups) from a Chromium / Edge profile's newest usable SNSS session file. */
export function readChromiumOpenTabs(profilePath: string): ImportedOpenTabs {
  for (const filePath of findChromiumSessionFiles(profilePath)) {
    try {
      const parsed = parseChromiumSessionBuffer(readFileSync(filePath))
      if (parsed.tabs.length > 0 || parsed.groups.length > 0) return parsed
    } catch {
      /* try next session file */
    }
  }
  return { tabs: [], groups: [] }
}

/** Decompresses a Mozilla `mozLz40\0` sessionstore file (Firefox / Zen). */
export function decompressMozLz4(raw: Uint8Array): Buffer | null {
  if (raw.length < 12) return null
  // 'mozLz40\0'
  if (
    raw[0] !== 0x6d ||
    raw[1] !== 0x6f ||
    raw[2] !== 0x7a ||
    raw[3] !== 0x4c ||
    raw[4] !== 0x7a ||
    raw[5] !== 0x34 ||
    raw[6] !== 0x30 ||
    raw[7] !== 0x00
  ) {
    return null
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const expectedSize = view.getUint32(8, true)
  if (expectedSize === 0 || expectedSize > 64 * 1024 * 1024) return null

  const out = Buffer.allocUnsafe(expectedSize)
  let src = 12
  let dst = 0
  while (src < raw.length) {
    const token = raw[src++]
    let litLen = token >> 4
    if (litLen === 15) {
      let b = 255
      while (b === 255 && src < raw.length) {
        b = raw[src++]
        litLen += b
      }
    }
    if (src + litLen > raw.length || dst + litLen > expectedSize) return null
    out.set(raw.subarray(src, src + litLen), dst)
    src += litLen
    dst += litLen

    if (src >= raw.length) break
    if (src + 2 > raw.length) return null
    const matchOffset = raw[src] | (raw[src + 1] << 8)
    src += 2
    if (matchOffset === 0 || matchOffset > dst) return null

    let matchLen = (token & 0x0f) + 4
    if ((token & 0x0f) === 15) {
      let b = 255
      while (b === 255 && src < raw.length) {
        b = raw[src++]
        matchLen += b
      }
    }
    if (dst + matchLen > expectedSize) return null
    for (let i = 0; i < matchLen; i++) {
      out[dst] = out[dst - matchOffset]
      dst++
    }
  }
  return dst === expectedSize ? out : out.subarray(0, dst)
}

/** Extracts open web tabs (and tab groups) from parsed Firefox / Zen sessionstore JSON. */
export function parseFirefoxSessionJson(raw: unknown): ImportedOpenTabs {
  const obj = raw as {
    windows?: Array<{
      groups?: Array<{ id?: string; name?: string; collapsed?: boolean }>
      tabs?: Array<{
        index?: number
        groupId?: string
        entries?: Array<{ url?: string; title?: string }>
      }>
    }>
  } | null
  if (!Array.isArray(obj?.windows)) return { tabs: [], groups: [] }
  const seen = new Set<string>()
  const tabs: ImportedLink[] = []
  const groupBuckets = new Map<string, ImportedOpenTabGroup>()
  let total = 0

  for (const win of obj.windows) {
    const groupMeta = new Map<string, { name: string; collapsed: boolean }>()
    for (const g of win?.groups ?? []) {
      if (g?.id) {
        groupMeta.set(g.id, { name: (g.name ?? '').trim() || 'Tab Group', collapsed: Boolean(g.collapsed) })
      }
    }
    for (const tab of win?.tabs ?? []) {
      if (total >= MAX_OPEN_TABS_IMPORT) return { tabs, groups: [...groupBuckets.values()] }
      const entries = tab?.entries
      if (!Array.isArray(entries) || entries.length === 0) continue
      const idx =
        typeof tab.index === 'number' && tab.index >= 1 ? Math.min(tab.index - 1, entries.length - 1) : entries.length - 1
      const active = entries[idx]
      const url = (active?.url ?? '').trim()
      if (!isImportableUrl(url) || seen.has(url)) continue
      seen.add(url)
      total++
      const link: ImportedLink = { url, title: (active?.title ?? '').trim() }
      if (tab.groupId) {
        let bucket = groupBuckets.get(tab.groupId)
        if (!bucket) {
          const meta = groupMeta.get(tab.groupId)
          bucket = { name: meta?.name || 'Tab Group', collapsed: Boolean(meta?.collapsed), links: [] }
          groupBuckets.set(tab.groupId, bucket)
        }
        bucket.links.push(link)
      } else {
        tabs.push(link)
      }
    }
  }
  return { tabs, groups: [...groupBuckets.values()] }
}

function findFirefoxSessionFile(profilePath: string): string | null {
  const candidates = [
    join(profilePath, 'sessionstore-backups', 'recovery.jsonlz4'),
    join(profilePath, 'sessionstore-backups', 'recovery.baklz4'),
    join(profilePath, 'sessionstore.jsonlz4')
  ]
  return candidates.find((p) => existsSync(p)) ?? null
}

/** Reads open tabs (and tab groups) from a Firefox / Zen profile's sessionstore file. */
export function readFirefoxOpenTabs(profilePath: string): ImportedOpenTabs {
  const filePath = findFirefoxSessionFile(profilePath)
  if (!filePath) return { tabs: [], groups: [] }
  try {
    const decompressed = decompressMozLz4(readFileSync(filePath))
    if (!decompressed) return { tabs: [], groups: [] }
    return parseFirefoxSessionJson(JSON.parse(decompressed.toString('utf8')))
  } catch {
    return { tabs: [], groups: [] }
  }
}

function hasChromiumPasswordStore(profilePath: string): boolean {
  return existsSync(join(profilePath, 'Login Data')) || existsSync(join(profilePath, 'Login Data For Account'))
}

/** Derives Chromium's macOS AES-128 key from its Keychain Safe Storage secret. */
export function deriveChromiumMacKey(secret: string): Buffer {
  return pbkdf2Sync(secret, CHROMIUM_SALT, 1003, 16, 'sha1')
}

/** Decrypts a macOS Chromium `v10` AES-128-CBC password blob. */
export function decryptChromiumMacPassword(blob: Uint8Array, key: Buffer): string | null {
  if (blob.length < 19) return null
  if (blob[0] !== 0x76 || blob[1] !== 0x31 || blob[2] !== 0x30) return null // 'v10'
  const ciphertext = blob.subarray(3)
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) return null
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, CHROMIUM_MAC_IV)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Decrypts a Windows Chromium `v10`/`v11` AES-256-GCM password blob. */
export function decryptChromiumWinGcmPassword(blob: Uint8Array, masterKey: Buffer): string | null {
  if (blob.length < 3 + 12 + 16) return null
  if (blob[0] !== 0x76 || blob[1] !== 0x31 || (blob[2] !== 0x30 && blob[2] !== 0x31)) return null // 'v10' | 'v11'
  try {
    const nonce = blob.subarray(3, 15)
    const ciphertext = blob.subarray(15, blob.length - 16)
    const authTag = blob.subarray(blob.length - 16)
    const decipher = createDecipheriv('aes-256-gcm', masterKey, nonce)
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Decrypts a Linux Chromium `v10` (`peanuts`) or `v11` (keyring secret) password blob. */
export function decryptChromiumLinuxPassword(blob: Uint8Array, secret?: string | null): string | null {
  if (blob.length < 19 || blob[0] !== 0x76 || blob[1] !== 0x31) return null
  const isV10 = blob[2] === 0x30
  const isV11 = blob[2] === 0x31
  if (!isV10 && !isV11) return null
  const passphrase = isV10 ? 'peanuts' : secret
  if (!passphrase) return null
  const ciphertext = blob.subarray(3)
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) return null
  try {
    const key = pbkdf2Sync(passphrase, CHROMIUM_SALT, 1, 16, 'sha1')
    const decipher = createDecipheriv('aes-128-cbc', key, CHROMIUM_MAC_IV)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

export interface EncryptedLoginRow {
  url: string
  username: string
  passwordBlob: Uint8Array
}

/** Reads encrypted login rows from Chromium's `Login Data` and `Login Data For Account` DBs safely. */
export function readChromiumLoginRows(profilePath: string): EncryptedLoginRow[] {
  const out: EncryptedLoginRow[] = []
  for (const filename of ['Login Data', 'Login Data For Account']) {
    const dbPath = join(profilePath, filename)
    const rows = withSqliteCopy(dbPath, (db) => {
      try {
        return db
          .prepare(
            `SELECT origin_url, action_url, username_value, password_value
             FROM logins
             WHERE blacklisted_by_user = 0`
          )
          .all() as Array<{
          origin_url?: string | null
          action_url?: string | null
          username_value?: string | null
          password_value?: Uint8Array | null
        }>
      } catch {
        return []
      }
    })
    if (!rows) continue
    for (const r of rows) {
      const url = (r.origin_url || r.action_url || '').trim()
      if (!isImportableUrl(url)) continue
      const blob = r.password_value
      if (!(blob instanceof Uint8Array) || blob.length === 0) continue
      out.push({
        url,
        username: (r.username_value ?? '').trim(),
        passwordBlob: new Uint8Array(blob)
      })
    }
  }
  return out
}

async function readMacKeychainSecret(
  service: string,
  account?: string
): Promise<{ secret: string | null; denied: boolean }> {
  const run = async (args: string[]) => {
    try {
      const { stdout } = await execFileAsync('/usr/bin/security', args, { timeout: 60_000 })
      const secret = stdout.replace(/[\r\n]+$/, '')
      return { secret: secret || null, denied: false, notFound: !secret }
    } catch (err) {
      const e = err as { code?: number | string; stderr?: string }
      const stderr = String(e.stderr ?? '').toLowerCase()
      const code = Number(e.code)
      const notFound = code === 44 || stderr.includes('could not be found')
      const denied =
        code === 128 ||
        code === 51 ||
        stderr.includes('canceled') ||
        stderr.includes('denied') ||
        stderr.includes('not allowed')
      return { secret: null, denied, notFound }
    }
  }

  if (account) {
    const first = await run(['find-generic-password', '-w', '-s', service, '-a', account])
    if (first.secret || first.denied || !first.notFound) {
      return { secret: first.secret, denied: first.denied }
    }
  }
  const fallback = await run(['find-generic-password', '-w', '-s', service])
  return { secret: fallback.secret, denied: fallback.denied }
}

async function unprotectWindowsDpapi(base64Ciphertext: string): Promise<Buffer | null> {
  try {
    const script = [
      'Add-Type -AssemblyName System.Security;',
      '$b = [Convert]::FromBase64String($env:COOPER_DPAPI_B64);',
      '$p = [System.Security.Cryptography.ProtectedData]::Unprotect($b, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
      '[Console]::Out.Write([Convert]::ToBase64String($p))'
    ].join(' ')
    const powershellExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const { stdout } = await execFileAsync(
      powershellExe,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        env: { ...process.env, COOPER_DPAPI_B64: base64Ciphertext },
        timeout: 15_000,
        windowsHide: true
      }
    )
    const trimmed = stdout.trim()
    return trimmed ? Buffer.from(trimmed, 'base64') : null
  } catch {
    return null
  }
}

async function readLinuxSecretTool(app: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('secret-tool', ['lookup', 'application', app], { timeout: 10_000 })
    const secret = stdout.replace(/[\r\n]+$/, '')
    return secret || null
  } catch {
    return null
  }
}

/**
 * Reads and decrypts saved passwords from a Chromium / Edge profile.
 * Only called when the user explicitly opts in to importing passwords.
 */
export async function readChromiumPasswords(
  profile: DetectedBrowserProfile,
  opts?: {
    platform?: NodeJS.Platform
    getMacSecret?: (service: string, account?: string) => Promise<{ secret: string | null; denied: boolean }>
    unprotectWinDpapi?: (base64Ciphertext: string) => Promise<Buffer | null>
    getLinuxSecret?: (app: string) => Promise<string | null>
  }
): Promise<{ passwords: ImportedPasswordEntry[]; note?: string }> {
  const rows = readChromiumLoginRows(profile.profilePath)
  if (rows.length === 0) return { passwords: [] }

  const platform = opts?.platform ?? process.platform
  const def = BROWSER_DEFS.find((d) => d.id === profile.browserId)
  const decrypted: ImportedPasswordEntry[] = []
  const seen = new Set<string>()
  const pushEntry = (row: EncryptedLoginRow, password: string | null) => {
    if (!password) return
    const key = `${row.url}\0${row.username}\0${password}`
    if (seen.has(key)) return
    seen.add(key)
    decrypted.push({ url: row.url, username: row.username, password, notes: '' })
  }

  if (platform === 'darwin') {
    const service = def?.keychainService
    if (!service) {
      return {
        passwords: [],
        note: `Direct password import isn’t supported for ${profile.browserName}. Export a CSV and use Import from a file.`
      }
    }
    const lookup = opts?.getMacSecret ?? readMacKeychainSecret
    const { secret, denied } = await lookup(service, def.keychainAccount)
    if (!secret) {
      return {
        passwords: [],
        note: denied
          ? `Passwords weren’t imported because Keychain access was denied. You can also export a CSV from ${profile.browserName} and use Import from a file.`
          : `Couldn’t unlock ${profile.browserName}’s Keychain entry. You can export a CSV from ${profile.browserName} and use Import from a file.`
      }
    }
    const key = deriveChromiumMacKey(secret)
    for (const row of rows) {
      pushEntry(row, decryptChromiumMacPassword(row.passwordBlob, key))
    }
  } else if (platform === 'win32') {
    const localState = readJsonSafe(join(profile.profilePath, '..', 'Local State')) as {
      os_crypt?: { encrypted_key?: string }
    } | null
    const encKeyB64 = localState?.os_crypt?.encrypted_key
    if (!encKeyB64) {
      return {
        passwords: [],
        note: `Passwords in ${profile.browserName} couldn’t be read directly. Export a CSV from ${profile.browserName} and use Import from a file.`
      }
    }
    const rawKey = Buffer.from(encKeyB64, 'base64')
    if (rawKey.length <= 5 || rawKey.subarray(0, 5).toString('ascii') !== 'DPAPI') {
      return {
        passwords: [],
        note: `Passwords in ${profile.browserName} are protected in a format Cooper can’t read directly. Export a CSV from ${profile.browserName} and use Import from a file.`
      }
    }
    const unprotect = opts?.unprotectWinDpapi ?? unprotectWindowsDpapi
    const masterKey = await unprotect(rawKey.subarray(5).toString('base64'))
    if (!masterKey || masterKey.length !== 32) {
      return {
        passwords: [],
        note: `Passwords in ${profile.browserName} couldn’t be unlocked. Export a CSV from ${profile.browserName} and use Import from a file.`
      }
    }
    for (const row of rows) {
      pushEntry(row, decryptChromiumWinGcmPassword(row.passwordBlob, masterKey))
    }
  } else {
    const needsV11 = rows.some((r) => r.passwordBlob.length >= 3 && r.passwordBlob[0] === 0x76 && r.passwordBlob[1] === 0x31 && r.passwordBlob[2] === 0x31)
    const secret = needsV11 && def?.linuxApp ? await (opts?.getLinuxSecret ?? readLinuxSecretTool)(def.linuxApp) : null
    for (const row of rows) {
      pushEntry(row, decryptChromiumLinuxPassword(row.passwordBlob, secret))
    }
  }

  if (decrypted.length === 0) {
    return {
      passwords: [],
      note: `Passwords in ${profile.browserName} couldn’t be read directly. Export a CSV from ${profile.browserName} and use Import from a file.`
    }
  }
  return { passwords: decrypted }
}

/** Reads all requested data from a detected browser profile without modifying the source browser. */
export async function extractBrowserProfile(
  profile: DetectedBrowserProfile,
  opts: {
    openTabs?: boolean
    bookmarks: boolean
    pins: boolean
    history: boolean
    searchShortcuts: boolean
    passwords?: boolean
    installedExtensionIds: ReadonlySet<string>
  }
): Promise<BrowserImportPayload> {
  let openTabs: ImportedOpenTabs = { tabs: [], groups: [] }
  let bookmarks: ImportedBookmarkSet = { pins: [], folders: [] }
  let history: ImportedHistoryItem[] = []
  let search: ImportedSearchData = { searchEngine: null, shortcuts: [] }
  let passwords: ImportedPasswordEntry[] = []
  let passwordsNote: string | undefined
  let extensions: DetectedExtension[] = []

  if (profile.kind === 'firefox') {
    if (opts.openTabs) openTabs = readFirefoxOpenTabs(profile.profilePath)
    const places = readFirefoxPlaces(join(profile.profilePath, 'places.sqlite'), profile.browserName)
    if (opts.bookmarks || opts.pins) {
      bookmarks = {
        pins: opts.pins ? places.bookmarks.pins : [],
        folders: opts.bookmarks ? places.bookmarks.folders : []
      }
    }
    if (opts.history) history = places.history
  } else {
    if (opts.openTabs) {
      openTabs = readChromiumOpenTabs(profile.profilePath)
    }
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
    if (opts.passwords) {
      const pw = await readChromiumPasswords(profile)
      passwords = pw.passwords
      passwordsNote = pw.note
    }
    extensions = detectChromiumExtensions(profile.profilePath, opts.installedExtensionIds)
  }

  return {
    browserName: profile.browserName,
    profileName: profile.profileName,
    openTabs,
    bookmarks,
    history,
    search,
    passwords,
    passwordsNote,
    extensions
  }
}

export { MAX_TOTAL_BOOKMARK_PATHS }
