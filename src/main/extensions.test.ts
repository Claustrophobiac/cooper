import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { extensionIdFromManifestKey, normalizeUnpackedPath } from './extensions-unpacked'

const mocks = vi.hoisted(() => ({
  showOpenDialog: vi.fn(),
  showMessageBox: vi.fn(),
  loadAllExtensions: vi.fn(),
  installChromeWebStore: vi.fn(),
  uninstallExtension: vi.fn(),
  setSessionPartitionResolver: vi.fn(),
  handleCRXRequest: vi.fn(() => new Response('icon')),
  on: vi.fn(),
  createdWindows: [] as Array<{ opts: Record<string, unknown>; win: unknown }>
}))

vi.mock('electron', () => ({
  BrowserWindow: class {
    webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: vi.fn(),
      getURL: () => 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html',
      session: null as unknown
    })
    loadURL = vi.fn().mockResolvedValue(undefined)
    showInactive = vi.fn()
    maximize = vi.fn()
    minimize = vi.fn()
    setFullScreen = vi.fn()
    isDestroyed = () => false
    close = vi.fn()
    constructor(opts: Record<string, unknown>) {
      this.webContents.session = (opts.webPreferences as { session?: unknown } | undefined)?.session
      mocks.createdWindows.push({ opts, win: this })
    }
  },
  screen: {
    getDisplayNearestPoint: () => ({ workArea: { x: -1440, y: 24, width: 1440, height: 876 } })
  },
  dialog: {
    showOpenDialog: mocks.showOpenDialog,
    showMessageBox: mocks.showMessageBox
  },
  ipcMain: {
    handle: vi.fn(),
    on: vi.fn()
  },
  nativeImage: {
    createFromPath: vi.fn(() => ({ isEmpty: () => true }))
  }
}))

vi.mock('electron-chrome-extensions', () => {
  class MockECE {
    ctx: unknown
    api = {
      permissions: { permissionMap: new Map() },
      browserAction: { handleCRXRequest: mocks.handleCRXRequest }
    }
    constructor({ session }: { session: unknown }) {
      this.ctx = { session, router: { listeners: new Map(), onExtensionMessage: vi.fn(), addListener: vi.fn(), sendEvent: vi.fn() } }
    }
    on = mocks.on
    addTab = vi.fn()
    selectTab = vi.fn()
    getContextMenuItems = vi.fn(() => [])
  }
  return { ElectronChromeExtensions: MockECE, setSessionPartitionResolver: mocks.setSessionPartitionResolver }
})

vi.mock('electron-chrome-web-store', () => ({
  loadAllExtensions: mocks.loadAllExtensions,
  installChromeWebStore: mocks.installChromeWebStore,
  uninstallExtension: mocks.uninstallExtension
}))

import { Extensions, extensionIconDataUrl, pickManifestIcon, type TabHost } from './extensions'

class FakeSession {
  private loaded = new Map<string, Electron.Extension>()
  private emitter = new EventEmitter()
  startWorkerForScope = vi.fn(async () => {})
  registerPreloadScript = vi.fn()
  protocol = { handle: vi.fn() }
  loadCalls: string[] = []
  removeCalls: string[] = []

  extensions = {
    on: (event: string, listener: (...args: unknown[]) => void) => {
      this.emitter.on(event, listener)
    },
    getAllExtensions: () => [...this.loaded.values()],
    getExtension: (id: string) => this.loaded.get(id) ?? null,
    loadExtension: async (dirPath: string) => {
      this.loadCalls.push(dirPath)
      const manifestRaw = await import('node:fs/promises').then((fs) =>
        fs.readFile(join(dirPath, 'manifest.json'), 'utf8')
      )
      const manifest = JSON.parse(manifestRaw.replace(/^\uFEFF/, ''))
      const id =
        extensionIdFromManifestKey(manifest.key) ??
        `ext-${Buffer.from(normalizeUnpackedPath(dirPath)).toString('hex').slice(0, 16)}`
      const ext = {
        id,
        name: manifest.name,
        version: manifest.version,
        path: dirPath,
        url: `chrome-extension://${id}/`,
        manifest
      } as unknown as Electron.Extension
      this.loaded.set(id, ext)
      this.emitter.emit('extension-loaded', {}, ext)
      return ext
    },
    removeExtension: (id: string) => {
      this.removeCalls.push(id)
      this.loaded.delete(id)
    }
  }

  serviceWorkers = {
    startWorkerForScope: this.startWorkerForScope
  }

  seedStoreExtension(id: string, name = 'Store Ext', version = '1.0.0'): void {
    this.loaded.set(id, {
      id,
      name,
      version,
      path: `/store/${id}/${version}_0`,
      url: `chrome-extension://${id}/`,
      manifest: { manifest_version: 3, name, version }
    } as unknown as Electron.Extension)
  }
}

const tempDirs: string[] = []
const activeExtensions: Extensions[] = []

function makeExtDir(manifest: Record<string, unknown>, prefix = 'cooper-unpacked-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return dir
}

function makeExtensions(
  session: FakeSession,
  unpackedStore?: ConstructorParameters<typeof Extensions>[3]
): Extensions {
  const storeDir = mkdtempSync(join(tmpdir(), 'cooper-ext-store-'))
  tempDirs.push(storeDir)
  const exts = new Extensions(dummyHost, storeDir, session as unknown as Electron.Session, unpackedStore)
  activeExtensions.push(exts)
  return exts
}

const dummyHost: TabHost = {
  window: () => ({}) as Electron.BaseWindow,
  createTab: () => null,
  selectTab: () => {},
  removeTab: () => {}
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.createdWindows.length = 0
  mocks.installChromeWebStore.mockResolvedValue(undefined)
  mocks.uninstallExtension.mockResolvedValue(undefined)
})

afterEach(() => {
  while (activeExtensions.length) {
    activeExtensions.pop()!.dispose()
  }
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Extension popup sizing', () => {
  async function setup(extensionId = 'compact') {
    const session = new FakeSession()
    await makeExtensions(session).init()
    const created = mocks.on.mock.calls.find(([event]) => event === 'browser-action-popup-created')![1]
    let bounds = { width: 800, height: 600 }
    const resize = vi.fn((size: typeof bounds) => { bounds = size })
    const parent = { x: -1200, y: 50, width: 960, height: 800 }
    const popup = Object.assign(new EventEmitter(), {
      extensionId,
      parent: { isDestroyed: () => false, getContentBounds: () => parent },
      anchorRect: { x: 100, y: 750, width: 30, height: 30 },
      alignment: 'top right',
      browserWindow: { isDestroyed: () => false, getBounds: () => bounds },
      setSize: resize
    })
    created(popup)
    function position() {
      const point = { x: 0, y: 0 }
      popup.emit('will-move', point)
      return point
    }
    return { popup, resize, size: () => bounds, position, parent }
  }

  it('starts Pass at its declared size and rejects narrow viewport echoes', async () => {
    const { popup, size, position } = await setup('ghmbeldphafepmbegfdlkpapadhbakde')
    expect(size()).toEqual({ width: 600, height: 430 })
    for (const width of [0, 356, 600, 357]) {
      popup.setSize({ width, height: 430 })
      expect(size()).toEqual({ width: 600, height: 430 })
      expect(position()).toEqual({ x: -1100, y: 362 })
    }
  })

  it('flips below, clamps at the right edge and fits beside the button in short windows', async () => {
    const { popup, position, parent } = await setup()
    popup.setSize({ width: 300, height: 400 })
    popup.anchorRect = { x: 900, y: 20, width: 30, height: 30 }
    expect(position()).toEqual({ x: -548, y: 108 })
    parent.height = 480
    popup.anchorRect = { x: 20, y: 240, width: 30, height: 30 }
    expect(position()).toEqual({ x: -1142, y: 58 })
    parent.width = 200
    parent.height = 200
    parent.x = -200
    popup.anchorRect.y = 140
    expect(position()).toEqual({ x: -308, y: 228 })
  })

  it('keeps complete sizes for other extensions and allows them to shrink', async () => {
    const { popup, resize, size } = await setup()
    popup.setSize({ width: 25, height: 25 })
    popup.setSize({ width: 600, height: 430 })
    popup.setSize({ width: 0, height: 430 })
    popup.setSize({ width: 25, height: 430 })
    popup.setSize({ width: 356, height: 0 })
    popup.setSize({ width: 0, height: 500 })
    expect(resize).toHaveBeenCalledTimes(1)
    expect(size()).toEqual({ width: 600, height: 430 })
    popup.setSize({ width: 356, height: 430 })
    expect(size()).toEqual({ width: 356, height: 430 })
  })
})

describe('Extensions unpacked lifecycle', () => {
  it('loads, mirrors across sessions, starts MV3 service workers, and persists', async () => {
    const dir = makeExtDir({
      manifest_version: 3,
      name: 'My Dev Ext',
      version: '0.1.0',
      background: { service_worker: 'sw.js' }
    })
    const saved: string[][] = []
    const defaultSession = new FakeSession()
    const isolatedSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save: (paths) => saved.push(paths)
    })

    await exts.init()
    await exts.ensure(isolatedSession as unknown as Electron.Session)

    const res = await exts.loadUnpacked(dir)
    expect(res.error).toBeUndefined()
    expect(res.loadedName).toBe('My Dev Ext')
    expect(res.extensions).toHaveLength(1)
    expect(res.extensions[0]).toMatchObject({
      name: 'My Dev Ext',
      version: '0.1.0',
      unpacked: true,
      path: normalizeUnpackedPath(dir)
    })
    expect(saved).toEqual([[normalizeUnpackedPath(dir)]])
    expect(defaultSession.extensions.getAllExtensions()).toHaveLength(1)
    expect(isolatedSession.extensions.getAllExtensions()).toHaveLength(1)
    expect(defaultSession.startWorkerForScope).toHaveBeenCalledTimes(1)
    expect(isolatedSession.startWorkerForScope).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid folders without persisting them', async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'cooper-empty-'))
    tempDirs.push(emptyDir)
    const save = vi.fn()
    const defaultSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save
    })
    await exts.init()

    const res = await exts.loadUnpacked(emptyDir)
    expect(res.error).toContain('No manifest.json')
    expect(res.extensions).toEqual([])
    expect(save).not.toHaveBeenCalled()
  })

  it('reloads unpacked extensions across all sessions and reflects manifest edits', async () => {
    const dir = makeExtDir({ manifest_version: 3, name: 'Live Ext', version: '1.0.0' })
    const defaultSession = new FakeSession()
    const isolatedSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save: () => {}
    })
    await exts.init()
    await exts.ensure(isolatedSession as unknown as Electron.Session)

    const loaded = await exts.loadUnpacked(dir)
    const id = loaded.extensions[0]!.id

    // Edit manifest on disk and reload.
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Live Ext', version: '1.0.1' }))
    const reloaded = await exts.reloadUnpacked(id)
    expect(reloaded.error).toBeUndefined()
    expect(reloaded.reloaded).toBe(true)
    expect(reloaded.extensions[0]?.version).toBe('1.0.1')
    expect(defaultSession.removeCalls).toContain(id)
    expect(isolatedSession.removeCalls).toContain(id)
  })

  it('keeps an unpacked entry with its error when reload fails and recovers after fix', async () => {
    const dir = makeExtDir({ manifest_version: 3, name: 'Flaky Ext', version: '1.0.0' })
    const defaultSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save: () => {}
    })
    await exts.init()

    const loaded = await exts.loadUnpacked(dir)
    const id = loaded.extensions[0]!.id

    writeFileSync(join(dir, 'manifest.json'), '{ invalid json')
    const broken = await exts.reloadUnpacked(id)
    expect(broken.error).toContain('Could not read manifest.json')
    expect(broken.extensions).toHaveLength(1)
    expect(broken.extensions[0]?.error).toContain('Could not read manifest.json')
    const placeholderId = broken.extensions[0]!.id

    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Flaky Ext', version: '1.0.2' }))
    const fixed = await exts.reloadUnpacked(placeholderId)
    expect(fixed.error).toBeUndefined()
    expect(fixed.extensions).toHaveLength(1)
    expect(fixed.extensions[0]?.error).toBeUndefined()
    expect(fixed.extensions[0]?.version).toBe('1.0.2')
  })

  it('deduplicates symlinked paths to the same unpacked extension folder', async () => {
    const dir = makeExtDir({ manifest_version: 3, name: 'Symlink Ext', version: '1.0.0' })
    const parent = mkdtempSync(join(tmpdir(), 'cooper-link-'))
    tempDirs.push(parent)
    const link = join(parent, 'alias')
    // Windows lets any account make a junction, but not a symlink. Other systems ignore the type.
    symlinkSync(dir, link, 'junction')

    const defaultSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save: () => {}
    })
    await exts.init()

    await exts.loadUnpacked(dir)
    const again = await exts.loadUnpacked(link)
    expect(again.reloaded).toBe(true)
    expect(again.extensions).toHaveLength(1)
  })

  it('removes unpacked extensions from all sessions and persistence without deleting files on disk', async () => {
    const dir = makeExtDir({ manifest_version: 3, name: 'Keep My Files', version: '1.0.0' })
    let persisted: string[] = []
    const defaultSession = new FakeSession()
    const isolatedSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => persisted,
      save: (paths) => (persisted = paths)
    })
    await exts.init()
    await exts.ensure(isolatedSession as unknown as Electron.Session)

    const loaded = await exts.loadUnpacked(dir)
    const id = loaded.extensions[0]!.id

    await exts.remove(id)
    expect(exts.list()).toEqual([])
    expect(persisted).toEqual([])
    expect(defaultSession.extensions.getAllExtensions()).toEqual([])
    expect(isolatedSession.extensions.getAllExtensions()).toEqual([])
    expect(mocks.uninstallExtension).not.toHaveBeenCalled()
    expect(existsSync(join(dir, 'manifest.json'))).toBe(true)
  })

  it('rejects unpacked extensions whose manifest.key collides with an installed store extension', async () => {
    const key = Buffer.from('same-public-key').toString('base64')
    const collidingId = extensionIdFromManifestKey(key)!
    const dir = makeExtDir({ manifest_version: 3, name: 'Local Copy', version: '1.0.0', key })

    const defaultSession = new FakeSession()
    defaultSession.seedStoreExtension(collidingId, 'Store Original')
    const exts = makeExtensions(defaultSession, {
      load: () => [],
      save: () => {}
    })
    await exts.init()

    const res = await exts.loadUnpacked(dir)
    expect(res.error).toContain('already installed')
    expect(res.extensions).toHaveLength(1)
    expect(res.extensions[0]?.name).toBe('Store Original')
  })

  it('loads remembered unpacked extensions on startup and records missing folders with an error', async () => {
    const goodDir = makeExtDir({ manifest_version: 3, name: 'Persisted Good', version: '2.0.0' })
    const missingDir = '/tmp/cooper-missing-ext-does-not-exist'

    const defaultSession = new FakeSession()
    const exts = makeExtensions(defaultSession, {
      load: () => [goodDir, missingDir],
      save: () => {}
    })
    await exts.init()

    const list = exts.list()
    expect(list).toHaveLength(2)
    const good = list.find((e) => e.name === 'Persisted Good')
    const bad = list.find((e) => e.path === normalizeUnpackedPath(missingDir))
    expect(good).toMatchObject({ unpacked: true, version: '2.0.0' })
    expect(good?.error).toBeUndefined()
    expect(bad).toMatchObject({ unpacked: true, error: 'Folder not found on disk.' })
  })
})

describe('pickManifestIcon', () => {
  it('prefers the next size up from the wanted size', () => {
    expect(pickManifestIcon({ '16': 'a.png', '48': 'b.png', '128': 'c.png' })).toBe('b.png')
    expect(pickManifestIcon({ '16': 'a.png', '64': 'b.png', '128': 'c.png' })).toBe('b.png')
  })
  it('falls back to the largest when every icon is smaller', () => {
    expect(pickManifestIcon({ '16': 'a.png', '32': 'b.png' })).toBe('b.png')
  })
  it('ignores missing or malformed icons', () => {
    expect(pickManifestIcon(undefined)).toBeUndefined()
    expect(pickManifestIcon({ big: 'x.png', '32': 5 })).toBeUndefined()
  })
})

it('retries a store worker that has not registered yet without blocking startup', async () => {
  const session = new FakeSession()
  const id = 'a'.repeat(32)
  session.seedStoreExtension(id)
  session.extensions.getExtension(id)!.manifest.background = { service_worker: 'background.js' }
  session.startWorkerForScope.mockRejectedValueOnce(new Error('Failed to start service worker.'))
  mocks.loadAllExtensions.mockImplementationOnce(async loader => {
    await loader.serviceWorkers.startWorkerForScope(`chrome-extension://${id}`)
  })
  const exts = makeExtensions(session)
  await exts.init()
  expect(session.startWorkerForScope).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(session.startWorkerForScope).toHaveBeenCalledTimes(2))
  expect(session.startWorkerForScope).toHaveBeenLastCalledWith(`chrome-extension://${id}/`)
})

describe('extensionIconDataUrl containment', () => {
  it('reads an in-directory icon and blocks sibling-prefix traversal and symlink escapes', () => {
    const root = mkdtempSync(join(tmpdir(), 'cooper-icon-test-'))
    tempDirs.push(root)
    const extDir = join(root, 'ext')
    const siblingDir = join(root, 'ext-secret')
    mkdirSync(extDir)
    mkdirSync(siblingDir)
    writeFileSync(join(extDir, 'ok.png'), Buffer.from([1, 2, 3]))
    writeFileSync(join(siblingDir, 'leak.png'), Buffer.from([9, 9, 9]))
    // Windows lets any account make a junction, but not a file symlink. Other systems ignore the type.
    symlinkSync(siblingDir, join(extDir, 'linked'), 'junction')
    if (process.platform !== 'win32') symlinkSync(join(siblingDir, 'leak.png'), join(extDir, 'sym.png'))

    expect(extensionIconDataUrl(extDir, { icons: { '48': 'ok.png' } })).toBe('data:image/png;base64,AQID')
    // Sibling prefix (`../ext-secret/leak.png`) used to pass naive `startsWith(dir)`.
    expect(extensionIconDataUrl(extDir, { icons: { '48': '../ext-secret/leak.png' } })).toBeUndefined()
    // Links inside extension dir pointing outside must also be rejected.
    expect(extensionIconDataUrl(extDir, { icons: { '48': 'linked/leak.png' } })).toBeUndefined()
    expect(extensionIconDataUrl(extDir, { icons: { '48': 'sym.png' } })).toBeUndefined()
  })
})

describe('createExtensionWindow hardening', () => {
  it('hardens webPreferences, blocks unsafe URLs, and installs navigation/popup guards', async () => {
    const session = new FakeSession()
    const exts = makeExtensions(session)
    await exts.init()
    const ece = (exts as unknown as { bySession: Map<unknown, unknown> }).bySession.get(session)
    const createWin = (exts as unknown as {
      createExtensionWindow(s: unknown, ext: unknown, details: Record<string, unknown>): {
        loadURL: ReturnType<typeof vi.fn>
        webContents: EventEmitter & { setWindowOpenHandler: ReturnType<typeof vi.fn> }
      }
    }).createExtensionWindow.bind(exts)

    const win = createWin(session, ece, { url: 'file:///etc/passwd', width: 99999, height: 99999 })
    expect(mocks.createdWindows).toHaveLength(1)
    expect(mocks.createdWindows[0].opts).toMatchObject({
      width: 3840,
      height: 2160,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false
      }
    })
    expect(win.loadURL).not.toHaveBeenCalled()

    // will-attach-webview is prevented
    const attachEv = { preventDefault: vi.fn() }
    win.webContents.emit('will-attach-webview', attachEv)
    expect(attachEv.preventDefault).toHaveBeenCalledOnce()

    // will-navigate blocks file:, data:, devtools:, and allows https:
    for (const bad of ['file:///etc/passwd', 'data:text/html,hi', 'devtools://devtools/bundled/inspector.html']) {
      const ev = { preventDefault: vi.fn() }
      win.webContents.emit('will-navigate', ev, bad)
      expect(ev.preventDefault, bad).toHaveBeenCalledOnce()
    }
    const okEv = { preventDefault: vi.fn() }
    win.webContents.emit('will-navigate', okEv, 'https://example.com/')
    expect(okEv.preventDefault).not.toHaveBeenCalled()

    // setWindowOpenHandler denies unsafe schemes and allows https with hardened options
    const openHandler = win.webContents.setWindowOpenHandler.mock.calls[0][0]
    expect(openHandler({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' })
    expect(openHandler({ url: 'https://example.com/' })).toMatchObject({
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }
    })
  })
})

describe('extension icons', () => {
  it('serves only Cooper’s own UI, and never makes up a profile', async () => {
    const session = new FakeSession()
    const exts = makeExtensions(session)
    await exts.init()
    const serve = session.protocol.handle.mock.calls[0][1] as (request: Request) => Response
    const ask = (query: string) => serve({ url: `crx://extension-icon/${'a'.repeat(32)}/32/2?${query}` } as Request).status

    expect(ask('')).toBe(404)
    expect(ask('key=guess')).toBe(404)
    expect(ask(`key=${exts.iconKey}&partition=persist:..%2F..%2Fescaped`)).toBe(404)
    expect(mocks.handleCRXRequest).not.toHaveBeenCalled()
    expect(ask(`key=${exts.iconKey}&partition=_self`)).toBe(200)

    const resolve = mocks.setSessionPartitionResolver.mock.calls[0][0] as (partition: string) => unknown
    expect(() => resolve('persist:../../escaped')).toThrow('Unknown profile')
  })
})

describe('extension updates', () => {
  it('replaces the old copy in every separate profile', async () => {
    const main = new FakeSession()
    const work = new FakeSession()
    const exts = makeExtensions(main)
    const key = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A'
    const v1 = makeExtDir({ manifest_version: 3, name: 'Tool', version: '1', key })
    const v2 = makeExtDir({ manifest_version: 3, name: 'Tool', version: '2', key })
    await exts.init()
    const { id } = await main.extensions.loadExtension(v1)
    await exts.ensure(work as unknown as Electron.Session)
    expect(work.extensions.getExtension(id)?.version).toBe('1')

    main.extensions.removeExtension(id)
    await main.extensions.loadExtension(v2)
    await vi.waitFor(() => expect(work.extensions.getExtension(id)?.version).toBe('2'))
    expect(work.loadCalls).toEqual([v1, v2])
    expect(main.loadCalls).toEqual([v1, v2])
  })
})
