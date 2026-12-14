import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn(),
    on: vi.fn()
  },
  nativeImage: {
    createFromPath: vi.fn(() => ({ isEmpty: () => true }))
  }
}))

import {
  ExtensionContextMenus,
  formatContextMenuTitle,
  getContextsFromParams,
  matchesChromePattern
} from './extension-context-menus'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeStoragePath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-ext-cm-'))
  tempDirs.push(dir)
  return join(dir, 'context-menus.json')
}

function makeFakeSession(exts: Array<{ id: string; name: string; version: string; manifest?: Record<string, unknown> }>) {
  const map = new Map(
    exts.map((e) => [
      e.id,
      {
        id: e.id,
        name: e.name,
        version: e.version,
        path: `/fake/${e.id}`,
        manifest: e.manifest ?? { manifest_version: 3, background: { service_worker: 'sw.js' } }
      } as unknown as Electron.Extension
    ])
  )
  const extEmitter = new EventEmitter()
  const swEmitter = new EventEmitter()
  const sent: Array<{ scope: string; channel: string; args: unknown[] }> = []

  const session = {
    extensions: {
      getExtension: (id: string) => map.get(id) ?? null,
      on: (ev: string, fn: (...args: unknown[]) => void) => extEmitter.on(ev, fn)
    },
    serviceWorkers: {
      on: (ev: string, fn: (...args: unknown[]) => void) => swEmitter.on(ev, fn),
      getWorkerFromVersionID: () => null,
      startWorkerForScope: vi.fn(async (scope: string) => ({
        send: (channel: string, ...args: unknown[]) => {
          sent.push({ scope, channel, args })
        }
      }))
    }
  } as unknown as Electron.Session

  return { session, map, extEmitter, sent }
}

function makeWc(session: Electron.Session, url = 'https://example.com/page', id = 42) {
  return {
    id,
    session,
    isDestroyed: () => false,
    getURL: () => url,
    getTitle: () => 'Example Page',
    isLoading: () => false,
    isCurrentlyAudible: () => false,
    isAudioMuted: () => false
  } as unknown as Electron.WebContents
}

function makeParams(overrides: Partial<Electron.ContextMenuParams> = {}): Electron.ContextMenuParams {
  return {
    x: 10,
    y: 20,
    frame: null,
    linkURL: '',
    linkText: '',
    pageURL: 'https://example.com/page',
    frameURL: '',
    srcURL: '',
    mediaType: 'none',
    hasImageContents: false,
    isEditable: false,
    selectionText: '',
    titleText: '',
    altText: '',
    suggestedFilename: '',
    selectionRect: { x: 0, y: 0, width: 0, height: 0 },
    selectionStartOffset: 0,
    referrerPolicy: { url: '', policy: 'default' },
    misspelledWord: '',
    dictionarySuggestions: [],
    frameCharset: 'UTF-8',
    formControlType: 'none',
    spellcheckEnabled: false,
    menuSourceType: 'mouse',
    mediaFlags: {
      inError: false,
      isPaused: false,
      isMuted: false,
      hasAudio: false,
      isLooping: false,
      isControlsVisible: false,
      canToggleControls: false,
      canPrint: false,
      canSave: false,
      canShowPictureInPicture: false,
      isShowingPictureInPicture: false,
      canRotate: false,
      canLoop: false
    },
    editFlags: {
      canUndo: false,
      canRedo: false,
      canCut: false,
      canCopy: false,
      canPaste: false,
      canDelete: false,
      canSelectAll: false,
      canEditRichly: false
    },
    ...overrides
  }
}

describe('matchesChromePattern', () => {
  it('handles <all_urls> and wildcard subdomains including apex domain', () => {
    expect(matchesChromePattern('<all_urls>', 'https://example.com/a')).toBe(true)
    expect(matchesChromePattern('<all_urls>', 'chrome://settings')).toBe(false)
    expect(matchesChromePattern('*://*.example.com/*', 'https://example.com/')).toBe(true)
    expect(matchesChromePattern('*://*.example.com/*', 'http://sub.example.com/foo?x=1')).toBe(true)
    expect(matchesChromePattern('*://*.example.com/*', 'https://notexample.com/')).toBe(false)
    expect(matchesChromePattern('https://docs.example.com/guide/*', 'https://docs.example.com/guide/intro')).toBe(true)
    expect(matchesChromePattern('https://docs.example.com/guide/*', 'http://docs.example.com/guide/intro')).toBe(false)
  })
})

describe('getContextsFromParams & formatContextMenuTitle', () => {
  it('separates page background from specific contexts', () => {
    const pageOnly = getContextsFromParams({ pageURL: 'https://example.com/' })
    expect(pageOnly.has('page')).toBe(true)
    expect(pageOnly.has('all')).toBe(true)

    const onLink = getContextsFromParams({ pageURL: 'https://example.com/', linkURL: 'https://a.test' })
    expect(onLink.has('link')).toBe(true)
    expect(onLink.has('all')).toBe(true)
    expect(onLink.has('page')).toBe(false)

    const inFrame = getContextsFromParams({ pageURL: 'https://a.test', frameURL: 'https://b.test' })
    expect(inFrame.has('frame')).toBe(true)
    expect(inFrame.has('page')).toBe(true)
  })

  it('replaces %s with trimmed and clipped selection text', () => {
    expect(formatContextMenuTitle('Translate "%s"', '  hello   world  ')).toBe('Translate "hello world"')
    expect(formatContextMenuTitle('Search %s', 'a'.repeat(40))).toBe(`Search ${'a'.repeat(32)}…`)
  })
})

describe('ExtensionContextMenus', () => {
  it('supports create, update, nested numeric parentId, remove, and grouping', () => {
    const { session } = makeFakeSession([{ id: 'ext1', name: 'Cool Ext', version: '1.0.0' }])
    const mgr = new ExtensionContextMenus()
    mgr.attachSession(session)

    mgr.create(session, 'ext1', { id: 1, title: 'Parent', contexts: ['link'] })
    mgr.create(session, 'ext1', { id: 2, parentId: 1, title: 'Child Action', contexts: ['link'] })
    mgr.create(session, 'ext1', { id: 'second', title: 'Hidden Initially', visible: false, contexts: ['link'] })

    const wc = makeWc(session)
    const linkParams = makeParams({ linkURL: 'https://target.test/item' })

    // Only one visible root -> shown directly without wrapper group
    let nodes = mgr.buildForWebContents(wc, linkParams)
    expect(nodes).toHaveLength(1)
    expect(nodes[0].label).toBe('Parent')
    expect(nodes[0].submenu?.map((s) => s.label)).toEqual(['Child Action'])

    // update() makes the second item visible -> both roots grouped under extension name
    mgr.update(session, 'ext1', 'second', { visible: true, title: 'Second Link Action' })
    nodes = mgr.buildForWebContents(wc, linkParams)
    expect(nodes).toHaveLength(1)
    expect(nodes[0].label).toBe('Cool Ext')
    expect(nodes[0].submenu?.map((s) => s.label)).toEqual(['Parent', 'Second Link Action'])

    // remove() deletes parent and its descendant child
    mgr.remove(session, 'ext1', 1)
    nodes = mgr.buildForWebContents(wc, linkParams)
    expect(nodes).toHaveLength(1)
    expect(nodes[0].label).toBe('Second Link Action')
  })

  it('enforces targetUrlPatterns even when targetUrl is empty', () => {
    const { session } = makeFakeSession([{ id: 'ext1', name: 'Img Ext', version: '1.0.0' }])
    const mgr = new ExtensionContextMenus()
    mgr.attachSession(session)
    mgr.create(session, 'ext1', {
      id: 'only-png',
      title: 'Inspect PNG',
      contexts: ['all'],
      targetUrlPatterns: ['*://*/*.png']
    })

    const wc = makeWc(session)
    expect(mgr.buildForWebContents(wc, makeParams())).toHaveLength(0)
    expect(mgr.buildForWebContents(wc, makeParams({ mediaType: 'image', srcURL: 'https://cdn.test/a.jpg' }))).toHaveLength(0)
    expect(mgr.buildForWebContents(wc, makeParams({ mediaType: 'image', srcURL: 'https://cdn.test/a.png' }))).toHaveLength(1)
  })

  it('toggles checkbox & radio items and delivers onClicked with checked/wasChecked and tab info', async () => {
    const { session, sent } = makeFakeSession([{ id: 'ext1', name: 'Toggle Ext', version: '1.0.0' }])
    const mgr = new ExtensionContextMenus()
    mgr.attachSession(session)

    mgr.create(session, 'ext1', { id: 'chk', type: 'checkbox', title: 'Auto Save', checked: false, contexts: ['page'] })
    mgr.create(session, 'ext1', { id: 'r1', type: 'radio', title: 'Mode A', checked: true, contexts: ['page'] })
    mgr.create(session, 'ext1', { id: 'r2', type: 'radio', title: 'Mode B', checked: false, contexts: ['page'] })

    const wc = makeWc(session)
    const nodes = mgr.buildForWebContents(wc, makeParams())
    const sub = nodes[0].submenu!
    expect(sub[0].checked).toBe(false)
    expect(sub[1].checked).toBe(true)
    expect(sub[2].checked).toBe(false)

    // Click checkbox -> flips false -> true
    sub[0].click!()
    // Click second radio -> flips r1 false, r2 true
    sub[2].click!()
    await Promise.resolve()

    const updated = mgr.buildForWebContents(wc, makeParams())[0].submenu!
    expect(updated[0].checked).toBe(true)
    expect(updated[1].checked).toBe(false)
    expect(updated[2].checked).toBe(true)

    expect(sent).toHaveLength(2)
    expect(sent[0].channel).toBe('cooper-crx-evt:contextMenus.onClicked')
    expect(sent[0].args[0]).toMatchObject({ menuItemId: 'chk', checked: true, wasChecked: false })
    expect(sent[0].args[1]).toMatchObject({ id: 42, url: 'https://example.com/page' })
    expect(sent[1].args[0]).toMatchObject({ menuItemId: 'r2', checked: true, wasChecked: false })
  })

  it('persists menus across restarts and clears them on version update or uninstall', () => {
    const storagePath = makeStoragePath()
    const extMeta = { id: 'ext1', name: 'Clipper', version: '1.0.0' }

    const s1 = makeFakeSession([extMeta])
    const m1 = new ExtensionContextMenus(storagePath)
    m1.onExtensionLoaded(s1.session, s1.map.get('ext1')!, 'install')
    m1.create(s1.session, 'ext1', { id: 'clip', title: 'Clip Page', contexts: ['page'] })
    m1.flushSave()

    // Restart with same version -> persisted item immediately available
    const s2 = makeFakeSession([extMeta])
    const m2 = new ExtensionContextMenus(storagePath)
    m2.onExtensionLoaded(s2.session, s2.map.get('ext1')!, 'startup')
    expect(m2.buildForWebContents(makeWc(s2.session), makeParams()).map((n) => n.label)).toEqual(['Clip Page'])

    // Restart with newer version -> stale persisted items cleared so update can re-register cleanly
    const s3 = makeFakeSession([{ ...extMeta, version: '2.0.0' }])
    const m3 = new ExtensionContextMenus(storagePath)
    m3.onExtensionLoaded(s3.session, s3.map.get('ext1')!, 'startup')
    expect(m3.buildForWebContents(makeWc(s3.session), makeParams())).toHaveLength(0)

    // Action context menu items match action/browser_action/page_action
    m3.create(s3.session, 'ext1', { id: 'act', title: 'Quick Sync', contexts: ['action'] })
    expect(m3.buildForExtensionAction(s3.session, 'ext1', makeWc(s3.session)).map((n) => n.label)).toEqual(['Quick Sync'])
  })
})
