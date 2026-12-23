import { describe, expect, it, vi } from 'vitest'
import { PathEngine } from '../../main/paths'
import { searchNodes } from '../../main/search'
import { duplicates, matchScore, parseQuery } from '../../shared/palette'
import { SETTINGS_LINKS } from '../../shared/settings-links'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { SHORTCUT_BY_ID } from '../../shared/shortcuts'
import type { CooperApi, Snapshot } from '../../shared/types'
import { buildPalette, type Context, type Screen } from './paletteCommands'

function setup() {
  let seq = 0
  const e = new PathEngine(
    undefined,
    () => 1000,
    () => String(++seq)
  )
  const space = e.createSection(e.activeSpace.id, 'Design')
  const folder = e.createFolder(e.activeSpace.id, 'References', space.id)
  const p = e.createPath(e.activeSpace.id, folder.id)
  const first = e.addNode(p.id, null, 'https://example.org', { focus: true })
  e.updateNode(first.id, { title: 'Dark patterns in design' })
  const last = e.addNode(p.id, first.id, 'https://example.org/help', { focus: true })
  const s = {
    activeSpaceId: e.activeSpace.id,
    spaces: [e.activeSpace],
    sections: [space],
    folders: [folder],
    paths: [{ ...p, nodes: e.pathNodes(p.id) }],
    currentPathId: p.id,
    currentNodeId: last.id,
    pins: [],
    liveNodeIds: [last.id],
    mutedNodeIds: [],
    mediaSessions: [],
    sidebarVisible: true
  } as unknown as Snapshot
  const push = vi.fn<(screen: Screen, text?: string) => void>()
  const c: Context = {
    api: {} as CooperApi,
    s,
    prefs: DEFAULT_SETTINGS,
    fullscreen: false,
    extensions: [],
    folded: [],
    memory: { favorites: [], uses: {}, recent: [] },
    push,
    back: vi.fn(),
    finish: vi.fn(),
    update: vi.fn(),
    favorite: vi.fn(),
    color: () => ''
  }
  return { e, c, push, first, last, rows: (q: string) => buildPalette(c, q, searchNodes(e, q)) }
}

describe('palette search and command registry', () => {
  it('launches the selected extension by ID through the palette finish handler', async () => {
    const { c, rows } = setup()
    const icon = 'data:image/png;base64,AAAA'
    c.extensions = [{ id: 'abc', name: 'Bitwarden', icon }]
    c.api.paletteTask = vi.fn().mockResolvedValue(undefined)
    expect(rows('bitwarden')[0]).toMatchObject({ id: 'extension:abc', favicon: icon })
    expect(rows('extensions').some((r) => r.id === 'extension:abc')).toBe(true)
    await rows('>open bitwarden')[0].run()
    expect(c.api.paletteTask).not.toHaveBeenCalled()
    await vi.mocked(c.finish).mock.calls[0][0]()
    expect(c.api.paletteTask).toHaveBeenCalledWith({ type: 'activate-extension', id: 'abc' })
  })

  it.each([
    ['picture in picture', 'pictureInPicture'],
    ['pip', 'pictureInPicture'],
    ['auto picture in picture', 'floatingVideo'],
    ['/auto pip', 'floatingVideo'],
    ['>disable picture-in-picture', 'pictureInPicture'],
    ['turn off auto pip', 'floatingVideo'],
    ['switch pip off', 'pictureInPicture'],
    ['turn off search suggestions', 'searchSuggestions'],
    ['new tab', 'newPath'],
    ['workspace', 'newSpace'],
    ['preferences', 'settings'],
    ['night mode', 'theme'],
    ['downlaods', 'downloads'],
    ['new folder Books', 'newFolder'],
    ['/contrast', 'highContrastText'],
    ['@Design', 'section:2'],
    ['#References', 'folder:3']
  ])('resolves %s', (text, id) => {
    const { rows } = setup()
    expect(rows(text)[0].id).toBe(id)
  })
  it('covers every saved preference exactly once in settings search', () => {
    const { rows } = setup()
    const results = rows('/')
    const ids = new Set(results.map((r) => r.id))
    expect(ids.size).toBe(results.length)
    expect(Object.keys(DEFAULT_SETTINGS).filter((key) => !ids.has(key))).toEqual([])
    for (const r of results)
      expect(
        rows('/' + r.name).some((hit) => hit.id === r.id),
        r.name
      ).toBe(true)
  })
  it.each([
    ['startup', 'startupMode', 'new-path'],
    ['memory management', 'memoryMode', 'saver'],
    ['default zoom', 'defaultZoom', 125],
    ['alternate search engine', 'shiftReturnEngine', 'kagi'],
    ['email handler', 'mailtoHandler', 'gmail'],
    ['downloads click', 'downloadsClickMode', 'page'],
    ['middle click', 'middleClickRow', 'close'],
    ['closing behavior', 'defaultCloseMode', 'branch'],
    ['same site links', 'sameSiteLinks', 'replace'],
    ['cmd click', 'cmdClickLink', 'foreground'],
    ['sidebar width', 'sidebarWidth', 320]
  ] as const)('changes %s inline', (query, key, value) => {
    const { rows, c, push } = setup()
    const result = rows(query)[0]
    expect(result.id).toBe(key)
    result.run()
    const picker = push.mock.calls[0][0]
    picker
      .rows('', c.prefs)
      .find((r) => r.id === String(value))!
      .run()
    expect(c.update).toHaveBeenCalledWith({ [key]: value })
    expect(c.finish).not.toHaveBeenCalled()
  })
  it('uses the existing settings flows for every protected or complex destination', async () => {
    const { c, rows } = setup()
    const openSettings = vi.fn()
    c.api.openSettings = openSettings
    c.finish = async (run) => {
      await run()
    }
    const results = rows('/')
    for (const [id, item] of Object.entries(SETTINGS_LINKS)) {
      await results.find((r) => r.id === id)!.run()
      expect(openSettings).toHaveBeenLastCalledWith(item.section, { group: item.group, row: item.row })
    }
    expect(rows('disable adblock')[0].id).toBe('adBlock')
    expect(rows('turn off autofill passwords')[0].id).toBe('autofillPasswords')
    expect(c.update).not.toHaveBeenCalled()
  })
  it('keeps every PiP preference available without a video and respects explicit direction', () => {
    const { c, rows } = setup()
    c.prefs = { ...c.prefs, pictureInPicture: false, floatingVideo: false }
    expect(
      rows('pip')
        .filter((r) => r.value !== undefined)
        .map((r) => r.id)
    ).toEqual(['pictureInPicture', 'floatingVideo', 'floatingVideoOverApps'])
    rows('turn off auto pip')[0].run()
    expect(c.update).toHaveBeenLastCalledWith({ floatingVideo: false })
    rows('enable picture in picture')[0].run()
    expect(c.update).toHaveBeenLastCalledWith({ pictureInPicture: true })
  })
  it('preserves web, shortcut and address priority even with personalized ranking', () => {
    const { c, rows } = setup()
    c.memory.favorites.push('settings')
    c.memory.uses.settings = 999
    for (const q of [
      'https://example.org',
      'localhost:3000',
      'gh settings',
      'yt dark mode',
      'example.com',
      'obscure question with no matches'
    ])
      expect(rows(q)[0].id).toBe('web')
    expect(
      parseQuery('@site example', [{ keyword: '@site', name: 'Site', url: 'https://example.com/%s' }]).prefix
    ).toBe('')
  })
  it('keeps exact matches above weak fuzzy matches', () => {
    expect(matchScore('new tab', 'New Path', 'new tab')).toBeGreaterThan(matchScore('new tab', 'New tab position'))
    expect(matchScore('downlaods', 'Downloads')).toBeGreaterThan(0)
    expect(matchScore('design', 'Downloads')).toBe(0)
  })
  it('uses the registry for every available command and never promotes a destructive favorite', () => {
    const { c, rows } = setup()
    c.memory.favorites = ['closePage', 'newFolder']
    expect(rows('')[0].id).toBe('newFolder')
    expect(rows('').some((r) => r.danger)).toBe(false)
    const all = rows('>')
    for (const r of all) expect(SHORTCUT_BY_ID[r.shortcut!], r.id).toBeDefined()
    expect(new Set(all.map((r) => r.id)).size).toEqual(all.length)
    expect(all.some((r) => r.id === 'toggleFloatingVideo' || r.id === 'reopenClosed')).toBe(false)
    expect(all.some((r) => r.id === 'stopAgent')).toBe(false)

    c.s.agentAccessEnabled = true
    expect(rows('stop agent').some((r) => r.id === 'stopAgent')).toBe(true)
    expect(rows('>close page')[0].danger).toBe(true)
    expect(rows('/').every((r) => r.group === 'Settings')).toBe(true)
  })
  it('offers safe nested actions for a page and leaves the parent intact', () => {
    const { first, rows } = setup()
    const result = rows('dark patterns')[0]
    expect(result.id).toBe(first.id)
    const options = result.actions!()
    expect(options.find((r) => r.id === 'moveSpace')).toMatchObject({ detail: '2 pages', next: true })
    expect(options.find((r) => r.id === 'detach')).toBeUndefined()
    expect(rows('>move branch to new path')[0].id).toBe('detach')
  })
  it('does not read the clipboard or write settings while building results', () => {
    const { c, rows } = setup()
    expect(rows('clipboard').some((r) => r.id === 'searchClipboard')).toBe(true)
    expect(c.finish).not.toHaveBeenCalled()
    rows('/high contrast')[0].run()
    expect(c.update).toHaveBeenCalledWith({ highContrastText: !c.prefs.highContrastText })
  })
  it('keeps the active duplicate and only matches identical web URLs', () => {
    const { c, first } = setup()
    const path = c.s.paths[0]
    path.nodes.push(
      { ...first, id: 'other', lastVisitedAt: 99999 },
      { ...first, id: 'fragment', url: first.url + '#fragment' }
    )
    expect(duplicates([path], first.id).map((n) => n.id)).toEqual(['other'])
  })
})
