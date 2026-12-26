import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decompressMozLz4,
  decryptChromiumLinuxPassword,
  decryptChromiumMacPassword,
  decryptChromiumWinGcmPassword,
  deriveChromiumMacKey,
  detectChromiumExtensions,
  detectInstalledBrowsers,
  extractBrowserProfile,
  matchBuiltinSearchEngine,
  parseArcSidebar,
  parseChromiumBookmarks,
  parseChromiumKeywordRows,
  parseChromiumSessionBuffer,
  parseCooperHistoryJson,
  parseFirefoxSessionJson,
  parseNetscapeBookmarksHtml,
  parseSafariBookmarksJson,
  readChromiumHistory,
  readChromiumOpenTabs,
  readChromiumPasswords,
  readFirefoxOpenTabs,
  readFirefoxPlaces
} from './importer'
import { Store } from './store'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-importer-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('parseChromiumBookmarks', () => {
  it('extracts bookmarks bar links as pin candidates and nested folders cleanly', () => {
    const res = parseChromiumBookmarks({
      roots: {
        bookmark_bar: {
          type: 'folder',
          children: [
            { type: 'url', name: 'GitHub', url: 'https://github.com' },
            { type: 'url', name: 'Linear', url: 'https://linear.app' },
            { type: 'url', name: 'Unsafe', url: 'javascript:alert(1)' },
            {
              type: 'folder',
              name: 'Reading',
              children: [{ type: 'url', name: 'Matcha', url: 'https://en.wikipedia.org/wiki/Matcha' }]
            }
          ]
        },
        other: {
          type: 'folder',
          children: [{ type: 'url', name: 'Docs', url: 'https://developer.mozilla.org' }]
        }
      }
    })

    expect(res.pins.map((p) => p.url)).toEqual(['https://github.com', 'https://linear.app'])
    expect(res.folders.map((f) => f.name)).toEqual(['Bookmarks Bar / Reading', 'Bookmarks Bar', 'Other Bookmarks'])
    expect(res.folders.find((f) => f.name === 'Bookmarks Bar')?.links).toHaveLength(2)
  })
})

describe('parseArcSidebar', () => {
  it('maps Arc top apps to pins and space folders to Cooper folders', () => {
    const res = parseArcSidebar({
      sidebar: {
        containers: [
          {
            topAppsContainerIDs: ['top-1'],
            spaces: [
              'space-1',
              { title: 'Work', containerIDs: ['pinned', 'space-1-pinned'] }
            ],
            items: [
              'fav-1',
              {
                id: 'fav-1',
                parentID: 'top-1',
                title: 'Gmail',
                data: { tab: { savedURL: 'https://mail.google.com', savedTitle: 'Inbox' } }
              },
              'folder-1',
              {
                id: 'folder-1',
                parentID: 'space-1-pinned',
                title: 'Design'
              },
              'tab-1',
              {
                id: 'tab-1',
                parentID: 'folder-1',
                title: 'Figma',
                data: { tab: { savedURL: 'https://www.figma.com', savedTitle: 'Figma' } }
              }
            ]
          }
        ]
      }
    })

    expect(res.pins).toEqual([{ url: 'https://mail.google.com', title: 'Gmail' }])
    expect(res.folders).toEqual([
      {
        name: 'Work / Design',
        links: [{ url: 'https://www.figma.com', title: 'Figma' }]
      }
    ])
  })
})

describe('parseNetscapeBookmarksHtml', () => {
  it('parses folders, toolbar favorites, and unescapes entities', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks Bar</H3>
        <DL><p>
          <DT><A HREF="https://news.ycombinator.com">Hacker News</A>
          <DT><H3>Coffee &amp; Tea</H3>
          <DL><p>
            <DT><A HREF="https://example.com/tea?a=1&amp;b=2">Sencha &amp; Gyokuro</A>
          </DL><p>
        </DL><p>
      </DL>`
    const res = parseNetscapeBookmarksHtml(html)
    expect(res.pins).toEqual([{ url: 'https://news.ycombinator.com', title: 'Hacker News' }])
    expect(res.folders).toEqual([
      { name: 'Bookmarks Bar', links: [{ url: 'https://news.ycombinator.com', title: 'Hacker News' }] },
      { name: 'Bookmarks Bar / Coffee & Tea', links: [{ url: 'https://example.com/tea?a=1&b=2', title: 'Sencha & Gyokuro' }] }
    ])
  })
})

describe('bookmark titles', () => {
  it('decodes each entity once', () => {
    const res = parseNetscapeBookmarksHtml('<DL><p><DT><H3>HTML</H3><DL><p><DT><A HREF="https://a.com">The &amp;lt;b&amp;gt; tag &#39;x&#39;</A></DL><p></DL>')
    expect(res.folders[0].links[0].title).toBe("The &lt;b&gt; tag 'x'")
  })
})

describe('parseSafariBookmarksJson & parseCooperHistoryJson', () => {
  it('extracts Safari favorites and skips History/ReadingList', () => {
    const res = parseSafariBookmarksJson({
      WebBookmarkType: 'WebBookmarkTypeList',
      Children: [
        {
          WebBookmarkType: 'WebBookmarkTypeList',
          Title: 'BookmarksBar',
          Children: [
            { WebBookmarkType: 'WebBookmarkTypeLeaf', URLString: 'https://apple.com', URIDictionary: { title: 'Apple' } }
          ]
        },
        {
          WebBookmarkType: 'WebBookmarkTypeList',
          Title: 'com.apple.ReadingList',
          Children: [{ WebBookmarkType: 'WebBookmarkTypeLeaf', URLString: 'https://skip.me' }]
        }
      ]
    })
    expect(res.pins).toEqual([{ url: 'https://apple.com', title: 'Apple' }])
    expect(res.folders).toHaveLength(1)
    expect(res.folders[0].name).toBe('Favorites')
  })

  it('imports Cooper JSON export archives cleanly', () => {
    const res = parseCooperHistoryJson({
      spaces: [
        {
          name: 'Personal',
          paths: [
            {
              title: 'Tea',
              pages: [{ url: 'https://en.wikipedia.org/wiki/Matcha', title: 'Matcha', visitedAt: 1700000000000 }]
            }
          ]
        }
      ]
    })
    expect(res.bookmarks.folders).toEqual([
      { name: 'Personal', links: [{ url: 'https://en.wikipedia.org/wiki/Matcha', title: 'Matcha' }] }
    ])
    expect(res.history).toHaveLength(1)
    expect(res.history[0].source).toBe('Cooper')
  })
})

describe('search engine & shortcuts parsing', () => {
  it('recognizes built-in search engines and converts {searchTerms} keywords', () => {
    expect(matchBuiltinSearchEngine('https://kagi.com/search?q={searchTerms}')).toBe('kagi')
    expect(matchBuiltinSearchEngine('https://duckduckgo.com/?q={searchTerms}')).toBe('duckduckgo')
    const parsed = parseChromiumKeywordRows(
      [
        { short_name: 'Kagi', keyword: 'kagi.com', url: 'https://kagi.com/search?q={searchTerms}' },
        { short_name: 'MDN', keyword: 'mdn', url: 'https://developer.mozilla.org/en-US/search?q={searchTerms}' },
        { short_name: 'Internal', keyword: '@tabs', url: 'https://example.com/?q={searchTerms}' }
      ],
      'guid-kagi',
      ['guid-kagi', 'guid-mdn', 'guid-int']
    )
    expect(parsed.searchEngine).toBe('kagi')
    expect(parsed.shortcuts).toEqual([
      { keyword: 'mdn', name: 'MDN', url: 'https://developer.mozilla.org/en-US/search?q=%s' }
    ])
  })
})

describe('SQLite history & Firefox places readers', () => {
  it('reads Chromium History safely via temp copy and converts WebKit timestamps', () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'History')
    const db = new DatabaseSync(dbPath)
    db.exec('CREATE TABLE urls (url TEXT, title TEXT, visit_count INTEGER, hidden INTEGER, last_visit_time INTEGER)')
    const unixMs = 1765000000000
    const webkitBigInt = BigInt(unixMs + 11644473600000) * 1000n
    db.prepare('INSERT INTO urls VALUES (?, ?, ?, ?, ?)').run('https://github.com/trending', 'Trending', 12, 0, webkitBigInt)
    db.prepare('INSERT INTO urls VALUES (?, ?, ?, ?, ?)').run('chrome://settings', 'Settings', 3, 0, webkitBigInt)
    db.close()

    const items = readChromiumHistory(dbPath, 'Chrome')
    expect(items).toEqual([
      {
        url: 'https://github.com/trending',
        title: 'Trending',
        visitCount: 12,
        lastVisitedAt: unixMs,
        source: 'Chrome'
      }
    ])
  })

  it('reads Firefox places.sqlite bookmarks and history', () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'places.sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, hidden INTEGER, last_visit_date INTEGER);
      CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT, guid TEXT);
    `)
    const unixMs = 1765000000000
    const prTime = unixMs * 1000
    db.prepare('INSERT INTO moz_places VALUES (1, ?, ?, 5, 0, ?)').run('https://mozilla.org', 'Mozilla', prTime)
    db.prepare('INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, ?, ?)').run('root', 'root________')
    db.prepare('INSERT INTO moz_bookmarks VALUES (2, 2, NULL, 1, 0, ?, ?)').run('Toolbar', 'toolbar_____')
    db.prepare('INSERT INTO moz_bookmarks VALUES (3, 1, 1, 2, 0, ?, ?)').run('Mozilla Home', 'item1_______')
    db.close()

    const res = readFirefoxPlaces(dbPath, 'Firefox')
    expect(res.bookmarks.pins).toEqual([{ url: 'https://mozilla.org', title: 'Mozilla Home' }])
    expect(res.history).toHaveLength(1)
    expect(res.history[0].url).toBe('https://mozilla.org')
  })
})

describe('detectChromiumExtensions & detectInstalledBrowsers', () => {
  it('resolves localized names, flags password managers and 1Password native-messaging note', () => {
    const profileDir = makeTempDir()
    const bwId = 'nngceckbapebfimnlniiiahkandclblb'
    const opId = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
    const bwVer = join(profileDir, 'Extensions', bwId, '2026.1.0')
    const opVer = join(profileDir, 'Extensions', opId, '8.0.0')
    mkdirSync(join(bwVer, '_locales', 'en'), { recursive: true })
    mkdirSync(opVer, { recursive: true })
    writeFileSync(join(bwVer, 'manifest.json'), JSON.stringify({ name: '__MSG_appName__', version: '2026.1.0', default_locale: 'en' }))
    writeFileSync(join(bwVer, '_locales', 'en', 'messages.json'), JSON.stringify({ appName: { message: 'Bitwarden Password Manager' } }))
    writeFileSync(join(opVer, 'manifest.json'), JSON.stringify({ name: '1Password', version: '8.0.0' }))

    const exts = detectChromiumExtensions(profileDir, new Set())
    expect(exts.find((e) => e.id === bwId)).toMatchObject({
      name: 'Bitwarden Password Manager',
      passwordManager: true,
      installed: false
    })
    expect(exts.find((e) => e.id === opId)?.unsupportedReason).toMatch(/native messaging/i)
  })

  it('leaves ad and tracker blockers out, since Cooper blocks ads itself', () => {
    const profileDir = makeTempDir()
    const lite = 'ddkjiahejlhfcafbddmgiahcphecmpfh'
    const other = 'fgacdjnoljjfikkadhogeofgjoglooma'
    for (const [id, name] of [[lite, 'uBlock Origin Lite'], [other, 'Raycast Companion']]) {
      const dir = join(profileDir, 'Extensions', id, '1.0.0')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ name, version: '1.0.0' }))
    }
    expect(detectChromiumExtensions(profileDir, new Set()).map((e) => e.id)).toEqual([other])
  })

  it('detects Chrome profiles from Local State on macOS', () => {
    const fakeHome = makeTempDir()
    const chromeRoot = join(fakeHome, 'Library/Application Support/Google/Chrome')
    mkdirSync(join(chromeRoot, 'Default'), { recursive: true })
    mkdirSync(join(chromeRoot, 'Profile 1'), { recursive: true })
    writeFileSync(
      join(chromeRoot, 'Local State'),
      JSON.stringify({ profile: { info_cache: { Default: { name: 'Personal' }, 'Profile 1': { name: 'Work' } } } })
    )
    writeFileSync(join(chromeRoot, 'Default/Bookmarks'), '{}')
    writeFileSync(join(chromeRoot, 'Profile 1/Bookmarks'), '{}')

    const found = detectInstalledBrowsers({ home: fakeHome, platform: 'darwin', env: {} })
    expect(found.map((p) => `${p.browserName}:${p.profileName}`)).toEqual(['Chrome:Personal', 'Chrome:Work'])
  })
})

describe('Store imported history', () => {
  it('counts only new URLs and keeps them with the import that first brought them in', () => {
    const store = new Store(join(makeTempDir(), 'cooper.db'))
    const item = (url: string, batchId: string) => ({
      url,
      title: url,
      visitCount: 1,
      lastVisitedAt: 1,
      source: 'Dia',
      batchId
    })
    try {
      expect(store.saveImportedHistory([item('https://a.test/', 'one'), item('https://b.test/', 'one')])).toBe(2)
      expect(store.saveImportedHistory([item('https://a.test/', 'two'), item('https://c.test/', 'two')])).toBe(1)

      store.deleteImportedHistoryByBatch('two')
      expect(store.loadImportedHistory().map((h) => h.url).sort()).toEqual(['https://a.test/', 'https://b.test/'])
    } finally {
      store.close()
    }
  })
})

function buildSnssFile(commands: Array<{ id: number; payload: Buffer }>): Buffer {
  const header = Buffer.alloc(8)
  header.write('SNSS', 0, 'ascii')
  header.writeUInt32LE(3, 4)
  const parts: Buffer[] = [header]
  for (const cmd of commands) {
    const size = 1 + cmd.payload.length
    const frame = Buffer.alloc(3 + cmd.payload.length)
    frame.writeUInt16LE(size, 0)
    frame.writeUInt8(cmd.id, 2)
    cmd.payload.copy(frame, 3)
    parts.push(frame)
  }
  return Buffer.concat(parts)
}

function int32Pair(a: number, b: number): Buffer {
  const buf = Buffer.alloc(8)
  buf.writeInt32LE(a, 0)
  buf.writeInt32LE(b, 4)
  return buf
}

function updateNavPayload(tabId: number, navIndex: number, url: string, title: string): Buffer {
  const urlBuf = Buffer.from(url, 'utf8')
  const urlAligned = (urlBuf.length + 3) & ~3
  const titleBuf = Buffer.from(title, 'utf16le')
  const titleAligned = (titleBuf.length + 3) & ~3
  const bodySize = 4 + 4 + 4 + urlAligned + 4 + titleAligned
  const buf = Buffer.alloc(4 + bodySize)
  buf.writeUInt32LE(bodySize, 0)
  let p = 4
  buf.writeInt32LE(tabId, p)
  p += 4
  buf.writeInt32LE(navIndex, p)
  p += 4
  buf.writeUInt32LE(urlBuf.length, p)
  p += 4
  urlBuf.copy(buf, p)
  p += urlAligned
  buf.writeUInt32LE(title.length, p)
  p += 4
  titleBuf.copy(buf, p)
  return buf
}

function buildMozLz4LiteralOnly(jsonText: string): Buffer {
  const raw = Buffer.from(jsonText, 'utf8')
  const header = Buffer.alloc(12)
  header.write('mozLz40\0', 0, 'ascii')
  header.writeUInt32LE(raw.length, 8)
  const extra: number[] = []
  let token: number
  if (raw.length < 15) {
    token = raw.length << 4
  } else {
    token = 0xf0
    let rem = raw.length - 15
    while (rem >= 255) {
      extra.push(255)
      rem -= 255
    }
    extra.push(rem)
  }
  return Buffer.concat([header, Buffer.from([token, ...extra]), raw])
}

function tabGroupAssignPayload64(tabId: number, high: bigint, low: bigint, hasGroup: boolean): Buffer {
  const buf = Buffer.alloc(32)
  buf.writeInt32LE(tabId, 0)
  buf.writeBigUInt64LE(high, 8)
  buf.writeBigUInt64LE(low, 16)
  buf.writeUInt8(hasGroup ? 1 : 0, 24)
  return buf
}

function tabGroupMeta2Payload(high: bigint, low: bigint, title: string, color: number, collapsed: boolean): Buffer {
  const titleBuf = Buffer.from(title, 'utf16le')
  const titleAligned = (titleBuf.length + 3) & ~3
  const bodySize = 8 + 8 + 4 + titleAligned + 4 + 4
  const buf = Buffer.alloc(4 + bodySize)
  buf.writeUInt32LE(bodySize, 0)
  let p = 4
  buf.writeBigUInt64LE(high, p)
  p += 8
  buf.writeBigUInt64LE(low, p)
  p += 8
  buf.writeUInt32LE(title.length, p)
  p += 4
  titleBuf.copy(buf, p)
  p += titleAligned
  buf.writeUInt32LE(color, p)
  p += 4
  buf.writeInt32LE(collapsed ? 1 : 0, p)
  return buf
}

describe('Edge / Chromium & Firefox open tabs parsing', () => {
  it('parses SNSS open tabs in order, respects selected navigation, skips closed tabs/windows and internal URLs', () => {
    const pinnedPayload = Buffer.alloc(5)
    pinnedPayload.writeInt32LE(12, 0)
    pinnedPayload.writeUInt8(1, 4)

    const closedTabPayload = Buffer.alloc(12)
    closedTabPayload.writeInt32LE(13, 0)

    const closedWinPayload = Buffer.alloc(12)
    closedWinPayload.writeInt32LE(2, 0)

    const snss = buildSnssFile([
      // Tab 10 in window 1, index 1, navigated twice and stepped back to index 0
      { id: 0, payload: int32Pair(1, 10) },
      { id: 2, payload: int32Pair(10, 1) },
      { id: 6, payload: updateNavPayload(10, 0, 'https://docs.microsoft.com', 'Microsoft Docs') },
      { id: 6, payload: updateNavPayload(10, 1, 'https://bing.com', 'Bing') },
      { id: 7, payload: int32Pair(10, 0) },
      // Tab 11 in window 1, index 0 (internal edge://newtab -> skipped)
      { id: 0, payload: int32Pair(1, 11) },
      { id: 2, payload: int32Pair(11, 0) },
      { id: 6, payload: updateNavPayload(11, 0, 'edge://newtab/', 'New tab') },
      // Tab 12 in window 1, index 2, pinned -> should sort before unpinned tabs
      { id: 0, payload: int32Pair(1, 12) },
      { id: 2, payload: int32Pair(12, 2) },
      { id: 12, payload: pinnedPayload },
      { id: 6, payload: updateNavPayload(12, 0, 'https://mail.outlook.com', 'Outlook') },
      // Unknown Edge-specific command ID 200 -> gracefully skipped
      { id: 200, payload: Buffer.from([1, 2, 3, 4, 5]) },
      // Tab 13 in window 1, then closed
      { id: 0, payload: int32Pair(1, 13) },
      { id: 6, payload: updateNavPayload(13, 0, 'https://closed.example', 'Closed') },
      { id: 16, payload: closedTabPayload },
      // Tab 14 in window 2, then window 2 closed
      { id: 0, payload: int32Pair(2, 14) },
      { id: 6, payload: updateNavPayload(14, 0, 'https://closed-window.example', 'Closed Window') },
      { id: 17, payload: closedWinPayload }
    ])

    expect(parseChromiumSessionBuffer(snss)).toEqual({
      tabs: [
        { url: 'https://mail.outlook.com', title: 'Outlook' },
        { url: 'https://docs.microsoft.com', title: 'Microsoft Docs' }
      ],
      groups: []
    })
  })

  it('preserves Edge / Chromium open tab groups as folders with names, colors, and collapsed state', () => {
    const workHi = 0x1111222233334444n
    const workLo = 0x5555666677778888n
    const blueHi = 0xaaaabbbbccccddddn
    const blueLo = 0x1234567890abcdefn

    const snss = buildSnssFile([
      // Group metadata: "Work" (expanded) and unnamed Blue group (collapsed)
      { id: 27, payload: tabGroupMeta2Payload(workHi, workLo, 'Work', 4, false) },
      { id: 27, payload: tabGroupMeta2Payload(blueHi, blueLo, '', 1, true) },
      // Tab 1: ungrouped
      { id: 0, payload: int32Pair(1, 1) },
      { id: 2, payload: int32Pair(1, 0) },
      { id: 6, payload: updateNavPayload(1, 0, 'https://news.ycombinator.com', 'HN') },
      // Tab 2 & 3: in "Work" group
      { id: 0, payload: int32Pair(1, 2) },
      { id: 2, payload: int32Pair(2, 1) },
      { id: 6, payload: updateNavPayload(2, 0, 'https://github.com', 'GitHub') },
      { id: 25, payload: tabGroupAssignPayload64(2, workHi, workLo, true) },
      { id: 0, payload: int32Pair(1, 3) },
      { id: 2, payload: int32Pair(3, 2) },
      { id: 6, payload: updateNavPayload(3, 0, 'https://linear.app', 'Linear') },
      { id: 25, payload: tabGroupAssignPayload64(3, workHi, workLo, true) },
      // Tab 4: added to Work then ungrouped (has_group = false)
      { id: 0, payload: int32Pair(1, 4) },
      { id: 2, payload: int32Pair(4, 3) },
      { id: 6, payload: updateNavPayload(4, 0, 'https://example.com', 'Example') },
      { id: 25, payload: tabGroupAssignPayload64(4, workHi, workLo, true) },
      { id: 25, payload: tabGroupAssignPayload64(4, 0n, 0n, false) },
      // Tab 5: in unnamed Blue group (collapsed)
      { id: 0, payload: int32Pair(1, 5) },
      { id: 2, payload: int32Pair(5, 4) },
      { id: 6, payload: updateNavPayload(5, 0, 'https://developer.mozilla.org', 'MDN') },
      { id: 25, payload: tabGroupAssignPayload64(5, blueHi, blueLo, true) }
    ])

    expect(parseChromiumSessionBuffer(snss)).toEqual({
      tabs: [
        { url: 'https://news.ycombinator.com', title: 'HN' },
        { url: 'https://example.com', title: 'Example' }
      ],
      groups: [
        {
          name: 'Work',
          collapsed: false,
          links: [
            { url: 'https://github.com', title: 'GitHub' },
            { url: 'https://linear.app', title: 'Linear' }
          ]
        },
        {
          name: 'Blue Group',
          collapsed: true,
          links: [{ url: 'https://developer.mozilla.org', title: 'MDN' }]
        }
      ]
    })
  })

  it('picks the newest non-empty Session_<ts> file from an Edge profile', () => {
    const fakeHome = makeTempDir()
    const edgeProfile = join(fakeHome, 'Library/Application Support/Microsoft Edge/Default')
    mkdirSync(join(edgeProfile, 'Sessions'), { recursive: true })
    writeFileSync(join(edgeProfile, 'Bookmarks'), '{}')
    writeFileSync(join(edgeProfile, 'Login Data'), '')

    const older = buildSnssFile([
      { id: 0, payload: int32Pair(1, 1) },
      { id: 6, payload: updateNavPayload(1, 0, 'https://older.example', 'Older') }
    ])
    const newerEmpty = buildSnssFile([
      { id: 0, payload: int32Pair(1, 2) },
      { id: 6, payload: updateNavPayload(2, 0, 'edge://newtab/', 'New tab') }
    ])
    writeFileSync(join(edgeProfile, 'Sessions', 'Session_13370000000000001'), older)
    writeFileSync(join(edgeProfile, 'Sessions', 'Session_13370000000000002'), newerEmpty)

    const detected = detectInstalledBrowsers({ home: fakeHome, platform: 'darwin', env: {} })
    expect(detected).toHaveLength(1)
    expect(detected[0].browserId).toBe('edge')
    expect(detected[0].capabilities.openTabs).toBe(true)
    expect(detected[0].capabilities.passwords).toBe(true)

    expect(readChromiumOpenTabs(edgeProfile)).toEqual({
      tabs: [{ url: 'https://older.example', title: 'Older' }],
      groups: []
    })
  })

  it('decompresses mozLz4 and reads Firefox / Zen open tabs and tab groups', () => {
    const profileDir = makeTempDir()
    mkdirSync(join(profileDir, 'sessionstore-backups'), { recursive: true })
    const sessionJson = JSON.stringify({
      windows: [
        {
          groups: [{ id: 'g-1', name: 'Reading', collapsed: true }],
          tabs: [
            {
              index: 2,
              entries: [
                { url: 'https://first.example', title: 'First' },
                { url: 'https://active.example', title: 'Active Tab' }
              ]
            },
            {
              index: 1,
              groupId: 'g-1',
              entries: [{ url: 'https://en.wikipedia.org/wiki/Matcha', title: 'Matcha' }]
            },
            { index: 1, entries: [{ url: 'about:newtab', title: 'New Tab' }] }
          ]
        }
      ]
    })
    const compressed = buildMozLz4LiteralOnly(sessionJson)
    expect(decompressMozLz4(compressed)?.toString('utf8')).toBe(sessionJson)
    const expected = {
      tabs: [{ url: 'https://active.example', title: 'Active Tab' }],
      groups: [
        {
          name: 'Reading',
          collapsed: true,
          links: [{ url: 'https://en.wikipedia.org/wiki/Matcha', title: 'Matcha' }]
        }
      ]
    }
    expect(parseFirefoxSessionJson(JSON.parse(sessionJson))).toEqual(expected)
    writeFileSync(join(profileDir, 'sessionstore-backups', 'recovery.jsonlz4'), compressed)
    expect(readFirefoxOpenTabs(profileDir)).toEqual(expected)
  })
})

describe('Chromium / Edge password decryption & opt-in extraction', () => {
  function writeLoginDb(profileDir: string, rows: Array<{ url: string; user: string; blob: Buffer }>) {
    const db = new DatabaseSync(join(profileDir, 'Login Data'))
    db.exec(
      'CREATE TABLE logins (origin_url TEXT, action_url TEXT, username_value TEXT, password_value BLOB, blacklisted_by_user INTEGER)'
    )
    const stmt = db.prepare('INSERT INTO logins VALUES (?, ?, ?, ?, 0)')
    for (const r of rows) stmt.run(r.url, r.url, r.user, r.blob)
    db.close()
  }

  function makeEdgeProfile(profilePath: string) {
    return {
      id: 'edge:Default',
      browserId: 'edge',
      browserName: 'Edge',
      profileName: 'Default',
      profilePath,
      kind: 'chromium' as const,
      capabilities: {
        openTabs: false,
        bookmarks: false,
        pins: false,
        history: false,
        searchShortcuts: false,
        passwords: true,
        extensions: false
      }
    }
  }

  it('decrypts macOS v10, Windows AES-GCM v10, and Linux v10 password blobs', async () => {
    const macSecret = 'edge-test-safe-storage-secret'
    const macKey = deriveChromiumMacKey(macSecret)
    const macCipher = createCipheriv('aes-128-cbc', macKey, Buffer.alloc(16, 0x20))
    const macBlob = Buffer.concat([Buffer.from('v10'), macCipher.update('s3cret-mac!', 'utf8'), macCipher.final()])
    expect(decryptChromiumMacPassword(macBlob, macKey)).toBe('s3cret-mac!')

    const winMasterKey = randomBytes(32)
    const nonce = randomBytes(12)
    const winCipher = createCipheriv('aes-256-gcm', winMasterKey, nonce)
    const winCt = Buffer.concat([winCipher.update('s3cret-win!', 'utf8'), winCipher.final()])
    const winBlob = Buffer.concat([Buffer.from('v10'), nonce, winCt, winCipher.getAuthTag()])
    expect(decryptChromiumWinGcmPassword(winBlob, winMasterKey)).toBe('s3cret-win!')

    const linuxKey = pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1')
    const linuxCipher = createCipheriv('aes-128-cbc', linuxKey, Buffer.alloc(16, 0x20))
    const linuxBlob = Buffer.concat([Buffer.from('v10'), linuxCipher.update('s3cret-linux!', 'utf8'), linuxCipher.final()])
    expect(decryptChromiumLinuxPassword(linuxBlob)).toBe('s3cret-linux!')

    const root = makeTempDir()
    const profileDir = join(root, 'Default')
    mkdirSync(profileDir, { recursive: true })
    writeLoginDb(profileDir, [{ url: 'https://github.com/login', user: 'alice', blob: macBlob }])

    const res = await readChromiumPasswords(makeEdgeProfile(profileDir), {
      platform: 'darwin',
      getMacSecret: async (service, account) => {
        expect(service).toBe('Microsoft Edge Safe Storage')
        expect(account).toBe('Microsoft Edge')
        return { secret: macSecret, denied: false }
      }
    })
    expect(res.note).toBeUndefined()
    expect(res.passwords).toEqual([
      { url: 'https://github.com/login', username: 'alice', password: 's3cret-mac!', notes: '' }
    ])
  })

  it('returns a helpful note when Keychain access is denied and skips Keychain when Login Data is empty', async () => {
    const profileDir = makeTempDir()
    writeLoginDb(profileDir, [{ url: 'https://example.com', user: 'bob', blob: Buffer.from('v101234567890123456') }])

    const denied = await readChromiumPasswords(makeEdgeProfile(profileDir), {
      platform: 'darwin',
      getMacSecret: async () => ({ secret: null, denied: true })
    })
    expect(denied.passwords).toEqual([])
    expect(denied.note).toMatch(/Keychain access was denied/i)

    const emptyProfileDir = makeTempDir()
    writeLoginDb(emptyProfileDir, [])
    const getMacSecret = vi.fn()
    const empty = await readChromiumPasswords(makeEdgeProfile(emptyProfileDir), {
      platform: 'darwin',
      getMacSecret
    })
    expect(empty.passwords).toEqual([])
    expect(getMacSecret).not.toHaveBeenCalled()
  })

  it('does not touch passwords in extractBrowserProfile unless opts.passwords is true', async () => {
    const profileDir = makeTempDir()
    writeLoginDb(profileDir, [{ url: 'https://example.com', user: 'bob', blob: Buffer.from('v101234567890123456') }])
    const payload = await extractBrowserProfile(makeEdgeProfile(profileDir), {
      openTabs: false,
      bookmarks: false,
      pins: false,
      history: false,
      searchShortcuts: false,
      passwords: false,
      installedExtensionIds: new Set()
    })
    expect(payload.passwords).toEqual([])
    expect(payload.passwordsNote).toBeUndefined()
  })
})
