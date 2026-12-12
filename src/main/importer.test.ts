import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  detectChromiumExtensions,
  detectInstalledBrowsers,
  firefoxPrTimeToUnixMs,
  matchBuiltinSearchEngine,
  parseArcSidebar,
  parseChromiumBookmarks,
  parseChromiumKeywordRows,
  parseCooperHistoryJson,
  parseNetscapeBookmarksHtml,
  parseSafariBookmarksJson,
  readChromiumHistory,
  readFirefoxPlaces,
  webkitMicrosToUnixMs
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
          trails: [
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
    const webkitMicros = (unixMs + 11644473600000) * 1000
    const webkitBigInt = BigInt(unixMs + 11644473600000) * 1000n
    db.prepare('INSERT INTO urls VALUES (?, ?, ?, ?, ?)').run('https://github.com/trending', 'Trending', 12, 0, webkitBigInt)
    db.prepare('INSERT INTO urls VALUES (?, ?, ?, ?, ?)').run('chrome://settings', 'Settings', 3, 0, webkitBigInt)
    db.close()

    expect(webkitMicrosToUnixMs(webkitMicros)).toBe(unixMs)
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

    expect(firefoxPrTimeToUnixMs(prTime)).toBe(unixMs)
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
