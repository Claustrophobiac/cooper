import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron'
import type { BaseWindow, ContextMenuParams, MenuItem, Session, WebContents } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative } from 'node:path'
import { ElectronChromeExtensions, setSessionPartitionResolver } from 'electron-chrome-extensions'
import { installChromeWebStore, loadAllExtensions, uninstallExtension } from 'electron-chrome-web-store'
import type { ExtensionInfo, UnpackedExtensionResult } from '../shared/types'
import {
  ExtensionContextMenus,
  type ContextMenuTabInfo,
  type ExtensionMenuNode
} from './extension-context-menus'
import {
  formatExtensionError,
  normalizeUnpackedPath,
  unpackedPlaceholderId,
  validateUnpackedExtensionDir
} from './extensions-unpacked'
import { describeAccess, guardExtensionApis, mayOpenExtensionPage, type ExtensionGuard } from './extension-guard'
import { guardWebStore, isExtensionId } from './web-store-guard'

export type { ContextMenuTabInfo, ExtensionMenuNode }

// electron-chrome-extensions 4.10 compares origins literally. A check for
// https://account.proton.me/* must also succeed with an existing https://*/*
// grant. Use the session's live checks for both origins and named permissions.
function supportWildcardHosts(ext: ElectronChromeExtensions): void {
  type Check = (event: unknown, query: { origins?: string[]; permissions?: string[] }) => boolean
  // The library exposes no public hook for permissions.contains.
  type Router = { getHandler?(name: string): { callback: Check } }
  const { ctx } = ext as unknown as { ctx?: { router?: Router } }
  const handler = ctx?.router?.getHandler?.('permissions.contains')
  if (!handler) return
  const contains = handler.callback
  handler.callback = (event, query) => {
    if (contains(event, query)) return true
    if (!query.origins?.length || !contains(event, { permissions: query.permissions })) return false
    return query.origins.every(origin => {
      const has = (pattern: string) => contains(event, { origins: [pattern] })
      if (has(origin)) return true
      const match = /^(https?):\/\/[a-z0-9.-]+\/.*$/i.exec(origin)
      return !!match && (has(match[1] + '://*/*') || has('*://*/*') || has('<all_urls>'))
    })
  }
}

const ICON_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif'
}

/** The manifest icon closest to `want` px, preferring the next size up so it stays sharp. */
export function pickManifestIcon(icons: unknown, want = 48): string | undefined {
  if (!icons || typeof icons !== 'object') return undefined
  const sizes = Object.entries(icons as Record<string, unknown>)
    .filter((e): e is [string, string] => typeof e[1] === 'string' && Number(e[0]) > 0)
    .map(([k, v]) => [Number(k), v] as const)
    .sort((a, b) => a[0] - b[0])
  if (!sizes.length) return undefined
  return (sizes.find(([n]) => n >= want) ?? sizes[sizes.length - 1])[1]
}

const MAX_ICON_BYTES = 2 * 1024 * 1024

/** An extension's app icon as a data: URL, so any view can show it without crx://. */
export function extensionIconDataUrl(dir: string | undefined, manifest: unknown): string | undefined {
  if (!dir) return undefined
  type Action = { default_icon?: unknown }
  const info = manifest as { icons?: unknown; action?: Action; browser_action?: Action } | undefined
  const toolbar = (info?.action ?? info?.browser_action)?.default_icon
  const rel = pickManifestIcon(info?.icons) ?? (typeof toolbar === 'string' ? toolbar : pickManifestIcon(toolbar))
  const mime = rel && ICON_MIME[extname(rel).toLowerCase()]
  if (!rel || !mime) return undefined
  try {
    const realDir = realpathSync(dir)
    const candidate = join(realDir, rel.replace(/^\/+/, ''))
    const realFile = realpathSync(candidate)
    const relPath = relative(realDir, realFile)
    if (!relPath || relPath.startsWith('..') || isAbsolute(relPath)) return undefined
    const st = statSync(realFile)
    if (!st.isFile() || st.size > MAX_ICON_BYTES) return undefined
    return `data:${mime};base64,${readFileSync(realFile).toString('base64')}`
  } catch {
    return undefined
  }
}

function isSafeExtensionWindowUrl(session: Session, raw: string): boolean {
  const parsed = URL.parse(raw.trim())
  if (!parsed) return false
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.href === 'about:blank') return true
  if (parsed.protocol === 'chrome-extension:') {
    return isExtensionId(parsed.hostname) && !!session.extensions.getExtension(parsed.hostname)
  }
  return false
}

/** How extensions' chrome.tabs calls reach Cooper's paths. */
export interface TabHost {
  window: () => BaseWindow
  /** chrome.tabs.create → a new page in the path. Must return its live page. */
  createTab(url: string, active: boolean): WebContents | null
  /** chrome.tabs.update({ active: true }) */
  selectTab(wc: WebContents): void
  /** chrome.tabs.remove */
  removeTab(wc: WebContents): void
  /** Optional metadata for chrome.contextMenus.onClicked tab payloads. */
  tabInfo?: (wc: WebContents) => ContextMenuTabInfo
  /** The session of an existing separate profile, or null for any other partition name. */
  sessionForPartition?: (partition: string) => Session | null
  /** Returns true only for Cooper's sidebar toolbar WebContents. */
  isToolbarSender?: (wc: WebContents) => boolean
}

/** Persistence adapter for remembered local unpacked extension directories. */
export interface UnpackedExtensionStore {
  load(): string[]
  save(paths: string[]): void
}

interface UnpackedRecord {
  /** Normalized folder path on disk. */
  path: string
  /** Active Electron extension ID when loaded, or null if the last load failed. */
  id: string | null
  fallbackName: string
  fallbackVersion: string
  error?: string
}

/**
 * Chrome extension support: the chrome.* APIs (electron-chrome-extensions),
 * installing from the Chrome Web Store (electron-chrome-web-store), and loading
 * local unpacked extension folders, across every session pages use.
 */
export class Extensions {
  private bySession = new Map<Session, ElectronChromeExtensions>()
  private guards = new Map<Session, ExtensionGuard>()
  private extensionWindows = new WeakSet<BaseWindow>()
  private unpacked = new Map<string, UnpackedRecord>()
  private loading = new WeakMap<Session, Map<string, Promise<Electron.Extension>>>()
  private browserAliasChecked = false
  private browserAliasPath: string | null = null
  private contextMenus: ExtensionContextMenus
  private startupDone = false
  /** Store extensions' icons by id@version; unpacked ones are re-read since their files change in place. */
  private iconCache = new Map<string, string | null>()
  private pendingLifecycleHint = new Map<string, 'install' | 'update'>()
  private workerTimers = new Set<ReturnType<typeof setTimeout>>()
  /** Web pages share the sidebar's session, so only Cooper's own UI is given this. */
  readonly iconKey = randomBytes(16).toString('hex')

  constructor(
    private host: TabHost,
    private extensionsPath: string,
    private defaultSession: Session,
    private unpackedStore?: UnpackedExtensionStore
  ) {
    guardWebStore(ipcMain)
    this.contextMenus = new ExtensionContextMenus(
      extensionsPath ? join(extensionsPath, 'cooper-context-menus.json') : undefined,
      (wc) => host.tabInfo?.(wc) ?? {
        id: wc.id,
        windowId: host.window().id ?? 1,
        url: wc.getURL(),
        title: wc.getTitle(),
        active: true
      },
      (session, extensionId, wc) => this.guards.get(session)?.useOnTab(extensionId, wc)
    )
  }

  dispose(): void {
    this.contextMenus.dispose()
    for (const timer of this.workerTimers) clearTimeout(timer)
    this.workerTimers.clear()
  }

  async init(): Promise<void> {
    // The library would otherwise create a session, and its folder, for any name it is given.
    setSessionPartitionResolver(partition => {
      const session = this.host.sessionForPartition?.(partition)
      if (!session) throw new Error('Unknown profile')
      return session
    })
    // The sidebar shows extension buttons, which load icons over crx://.
    this.defaultSession.protocol.handle('crx', request => this.serveIcon(request))
    await this.ensure(this.defaultSession, true)
    await this.loadRememberedUnpacked()
    this.startupDone = true
  }

  private serveIcon(request: Request): Response {
    const missing = (): Response => new Response(null, { status: 404 })
    const params = URL.parse(request.url)?.searchParams
    // One answer for every refusal, so a page can't tell which extensions are installed.
    if (params?.get('key') !== this.iconKey) return missing()
    const partition = params.get('partition') ?? '_self'
    const session = partition === '_self' ? this.defaultSession : this.host.sessionForPartition?.(partition)
    const ext = session && this.bySession.get(session)
    if (!ext) return missing()
    // The library keeps its icon lookup private; its own handler has no way to check the caller.
    type Icons = { api: { browserAction: { handleCRXRequest(request: Request): Response } } }
    return (ext as unknown as Icons).api.browserAction.handleCRXRequest(request)
  }

  /** Enables extensions in a session (default or an isolated space). */
  async ensure(session: Session, primary = false): Promise<void> {
    if (this.bySession.has(session)) return
    const host = this.host
    const ext: ElectronChromeExtensions = new ElectronChromeExtensions({
      session,
      async createTab(details) {
        const wc = host.createTab(details.url ?? 'about:blank', details.active !== false)
        if (!wc) throw new Error('Could not create tab')
        return [wc, host.window()]
      },
      selectTab: (wc) => host.selectTab(wc),
      removeTab: (wc) => host.removeTab(wc),
      createWindow: async (details): Promise<BrowserWindow> => this.createExtensionWindow(session, ext, details),
      removeWindow: (win) => {
        if (this.extensionWindows.has(win) && !win.isDestroyed()) win.close()
      },
      requestPermissions: (extension, permissions) => this.confirmPermissions(extension.name, permissions)
    })
    supportWildcardHosts(ext)
    this.guards.set(session, guardExtensionApis(ext, { isToolbarSender: host.isToolbarSender }))
    this.registerBrowserAliasPreload(session)
    this.contextMenus.attachSession(session)
    this.bySession.set(session, ext)
    ext.on('browser-action-popup-created', (popup: ActionPopup) => fitPopup(popup))
    // An install or load in one session is mirrored into the rest.
    session.extensions.on('extension-loaded', (_e, loaded) => {
      const hint = this.pendingLifecycleHint.get(loaded.path) ?? (this.startupDone && session === this.defaultSession ? 'install' : 'startup')
      this.contextMenus.onExtensionLoaded(session, loaded, hint)
      // Fresh Chrome Web Store installs call session.extensions.loadExtension directly
      // without starting MV3 service workers; start it here unless loadIntoSession already is.
      if (!this.loading.get(session)?.has(loaded.path) && this.startupDone) {
        void this.startServiceWorker(session, loaded)
      }
      void this.mirror(session, loaded)
    })
    if (!primary) {
      const toLoad = this.defaultSession.extensions
        .getAllExtensions()
        .filter((e) => !session.extensions.getExtension(e.id))
      if (toLoad.length > 0) {
        await Promise.all(
          toLoad.map((e) => this.loadIntoSession(session, e.path).catch((err) => console.error('[extensions] load', err)))
        )
      }
    }
    if (primary) {
      // Keep the Web Store's discovery and version selection. Its eager worker
      // start races Chromium registration, so route just that call through Cooper.
      const loader = {
        extensions: session.extensions,
        serviceWorkers: {
          startWorkerForScope: async (scope: string) => {
            const ext = session.extensions.getExtension(new URL(scope).hostname)
            if (ext) void this.startServiceWorker(session, ext)
          }
        }
      }
      try {
        await loadAllExtensions(loader as unknown as Session, this.extensionsPath)
      } catch (err) {
        console.error('[extensions] store discovery failed', err)
      }
    }
    try {
      await installChromeWebStore({
        session,
        extensionsPath: this.extensionsPath,
        // Secondary sessions already mirrored loaded extensions above; avoid re-scanning disk.
        loadExtensions: false,
        // One updater is enough; every session reads the same folder.
        autoUpdate: primary,
        // Chrome asks before a store page installs anything; so do we.
        beforeInstall: (details) => this.confirmInstall(details.localizedName, details.manifest)
      })
    } catch (err) {
      console.error('[extensions] web store setup failed', err)
    }
  }

  private registerBrowserAliasPreload(session: Session): void {
    if (!this.browserAliasChecked) {
      this.browserAliasChecked = true
      const filePath = join(__dirname, '../preload/extension-browser.js')
      if (existsSync(filePath)) this.browserAliasPath = filePath
      else console.error('[extensions] browser alias preload missing at', filePath)
    }
    const filePath = this.browserAliasPath
    if (!filePath) return
    session.registerPreloadScript({
      id: 'cooper-crx-browser-frame',
      type: 'frame',
      filePath
    })
    session.registerPreloadScript({
      id: 'cooper-crx-browser-sw',
      type: 'service-worker',
      filePath
    })
  }

  private createExtensionWindow(
    session: Session,
    ext: ElectronChromeExtensions,
    details: {
      url?: string | string[]
      width?: number
      height?: number
      left?: number
      top?: number
      focused?: boolean
      state?: string
      type?: string
    }
  ): BrowserWindow {
    const isPopup = details.type === 'popup' || details.type === 'panel'
    const clampDim = (val: unknown, fallback: number, max: number) =>
      typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(200, Math.round(val))) : fallback
    const popupWin = new BrowserWindow({
      width: clampDim(details.width, isPopup ? 520 : 960, 3840),
      height: clampDim(details.height, isPopup ? 680 : 720, 2160),
      x: typeof details.left === 'number' && Number.isFinite(details.left) ? Math.round(details.left) : undefined,
      y: typeof details.top === 'number' && Number.isFinite(details.top) ? Math.round(details.top) : undefined,
      show: details.focused !== false,
      autoHideMenuBar: true,
      webPreferences: {
        session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false
      }
    })
    this.extensionWindows.add(popupWin)
    if (details.focused === false) popupWin.showInactive()
    if (details.state === 'maximized') popupWin.maximize()
    else if (details.state === 'minimized') popupWin.minimize()
    else if (details.state === 'fullscreen') popupWin.setFullScreen(true)

    const wc = popupWin.webContents
    wc.on('will-attach-webview', (e) => e.preventDefault())
    const allowNav = (nextUrl: string): boolean => {
      const parsed = URL.parse(nextUrl)
      if (!parsed) return false
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.href === 'about:blank') return true
      if (parsed.protocol === 'chrome-extension:') return this.mayOpen(wc, nextUrl)
      return false
    }
    wc.on('will-navigate', (e, nextUrl) => {
      if (!allowNav(nextUrl)) e.preventDefault()
    })
    wc.setWindowOpenHandler(({ url: nextUrl }) => {
      if (!allowNav(nextUrl)) return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
            allowRunningInsecureContent: false,
            webviewTag: false
          }
        }
      }
    })

    ext.addTab(wc, popupWin)
    const rawUrl = Array.isArray(details.url) ? details.url[0] : details.url
    if (typeof rawUrl === 'string' && rawUrl && isSafeExtensionWindowUrl(session, rawUrl)) {
      void popupWin.loadURL(rawUrl)
    }
    return popupWin
  }

  private async confirmPermissions(
    name: string,
    permissions: { permissions?: string[]; origins?: string[] }
  ): Promise<boolean> {
    if (!app?.isPackaged && process.env.COOPER_E2E === '1') return true
    const items = [...(permissions.permissions ?? []), ...(permissions.origins ?? [])]
    const { response } = await dialog.showMessageBox(this.host.window(), {
      type: 'question',
      message: `Allow “${name}” additional permissions?`,
      detail: items.length ? `It wants access to: ${items.join(', ')}` : undefined,
      buttons: ['Allow', 'Deny'],
      defaultId: 1,
      cancelId: 1
    })
    return response === 0
  }

  private async startServiceWorker(session: Session, ext: Electron.Extension): Promise<void> {
    if (ext.manifest?.manifest_version !== 3 || !ext.manifest?.background?.service_worker) return
    const scope = `chrome-extension://${ext.id}/`
    const attempt = async (delays: number[]): Promise<void> => {
      try {
        await session.serviceWorkers.startWorkerForScope(scope)
      } catch (error) {
        if (!delays.length) {
          console.error('[extensions] worker failed to start', ext.id, error)
          return
        }
        // Registration is asynchronous. Don't delay other extensions or the first page.
        const timer = setTimeout(() => {
          this.workerTimers.delete(timer)
          if (session.extensions.getExtension(ext.id)?.path === ext.path) void attempt(delays.slice(1))
        }, delays[0])
        timer.unref()
        this.workerTimers.add(timer)
      }
    }
    await attempt([100, 500, 1500, 3000])
  }

  private async loadIntoSession(session: Session, dirPath: string): Promise<Electron.Extension> {
    let byPath = this.loading.get(session)
    if (!byPath) {
      byPath = new Map()
      this.loading.set(session, byPath)
    }
    const existing = byPath.get(dirPath)
    if (existing) return existing

    const promise = (async () => {
      const ext = await session.extensions.loadExtension(dirPath)
      await this.startServiceWorker(session, ext)
      return ext
    })()

    byPath.set(dirPath, promise)
    try {
      return await promise
    } finally {
      byPath.delete(dirPath)
    }
  }

  private async mirror(from: Session, loaded: Electron.Extension): Promise<void> {
    const tasks: Promise<unknown>[] = []
    for (const session of this.bySession.keys()) {
      if (session === from) continue
      const current = session.extensions.getExtension(loaded.id)
      if (current?.path === loaded.path) continue
      // An update deletes the old version's folder, so its copy here has to be replaced.
      if (current) session.extensions.removeExtension(loaded.id)
      tasks.push(this.loadIntoSession(session, loaded.path).catch((err) => console.error('[extensions] mirror', err)))
    }
    if (tasks.length > 0) await Promise.all(tasks)
  }

  private persistUnpacked(): void {
    this.unpackedStore?.save([...this.unpacked.keys()])
  }

  private findUnpackedById(id: string): UnpackedRecord | undefined {
    for (const rec of this.unpacked.values()) {
      if (rec.id === id || unpackedPlaceholderId(rec.path) === id) return rec
    }
    return undefined
  }

  private hasStoreIdCollision(keyId: string | null, excludePath?: string): boolean {
    if (!keyId) return false
    const existing = this.defaultSession.extensions.getExtension(keyId)
    if (!existing) return false
    for (const rec of this.unpacked.values()) {
      if (rec.id === keyId && rec.path === excludePath) return false
    }
    return true
  }

  private removeFromAllSessions(id: string): void {
    for (const session of this.bySession.keys()) {
      try {
        session.extensions.removeExtension(id)
      } catch {
        /* not loaded there */
      }
    }
    try {
      this.defaultSession.extensions.removeExtension(id)
    } catch {
      /* not loaded there */
    }
  }

  private async loadRememberedUnpacked(): Promise<void> {
    const paths = this.unpackedStore?.load() ?? []
    const toLoad: { normalized: string; fallbackName: string; fallbackVersion: string }[] = []
    for (const rawPath of paths) {
      const normalized = normalizeUnpackedPath(rawPath)
      if (this.unpacked.has(normalized)) continue
      const check = validateUnpackedExtensionDir(normalized)
      if (!check.ok) {
        this.unpacked.set(normalized, {
          path: normalized,
          id: null,
          fallbackName: check.fallbackName,
          fallbackVersion: check.fallbackVersion,
          error: check.error
        })
        continue
      }
      if (this.hasStoreIdCollision(check.keyId)) {
        this.unpacked.set(normalized, {
          path: normalized,
          id: null,
          fallbackName: check.fallbackName,
          fallbackVersion: check.fallbackVersion,
          error: 'An extension with this ID is already installed.'
        })
        continue
      }
      // Reserve slot so duplicate stored paths aren't queued twice.
      this.unpacked.set(normalized, {
        path: normalized,
        id: null,
        fallbackName: check.fallbackName,
        fallbackVersion: check.fallbackVersion
      })
      toLoad.push({ normalized, fallbackName: check.fallbackName, fallbackVersion: check.fallbackVersion })
    }
    if (toLoad.length === 0) return
    await Promise.all(
      toLoad.map(async ({ normalized, fallbackName, fallbackVersion }) => {
        try {
          const loaded = await this.loadIntoSession(this.defaultSession, normalized)
          await this.mirror(this.defaultSession, loaded)
          this.unpacked.set(normalized, {
            path: normalized,
            id: loaded.id,
            fallbackName: loaded.name,
            fallbackVersion: loaded.version
          })
        } catch (err) {
          console.error('[extensions] load unpacked failed', normalized, err)
          this.unpacked.set(normalized, {
            path: normalized,
            id: null,
            fallbackName,
            fallbackVersion,
            error: formatExtensionError(err)
          })
        }
      })
    )
  }

  private async confirmInstall(
    name: string,
    manifest: Parameters<typeof describeAccess>[0]
  ): Promise<{ action: 'allow' | 'deny' }> {
    // Automated end-to-end runs can't click a native dialog.
    if (!app?.isPackaged && process.env.COOPER_E2E === '1') return { action: 'allow' }
    const { response } = await dialog.showMessageBox(this.host.window(), {
      type: 'question',
      message: `Add “${name}”?`,
      detail: describeAccess(manifest),
      buttons: ['Add Extension', 'Cancel'],
      // Enter must not install something by accident.
      defaultId: 1,
      cancelId: 1
    })
    return { action: response === 0 ? 'allow' : 'deny' }
  }

  addTab(wc: WebContents, owner: BaseWindow = this.host.window()): void {
    const ext = this.bySession.get(wc.session)
    if (!ext) return
    ext.addTab(wc, owner)
    // Native sign-in windows keep their opener and have their own active tab.
    // The extension library removes each tab when its WebContents is destroyed.
    wc.on('did-create-window', popup => this.addTab(popup.webContents, popup))
  }

  /** Whether a page may open this address. Only extension pages are restricted. */
  mayOpen(wc: WebContents, url: string): boolean {
    const target = URL.parse(url)
    if (target?.protocol !== 'chrome-extension:') return true
    const extension = wc.session.extensions.getExtension(target.hostname)
    return !!extension && mayOpenExtensionPage(extension.manifest, extension.id, wc.getURL(), url)
  }

  selectTab(wc: WebContents): void {
    this.bySession.get(wc.session)?.selectTab(wc)
  }

  contextMenuItems(wc: WebContents, params: ContextMenuParams): MenuItem[] {
    return this.bySession.get(wc.session)?.getContextMenuItems(wc, params) ?? []
  }

  contextMenuNodes(wc: WebContents, params: ContextMenuParams): ExtensionMenuNode[] {
    return this.contextMenus.buildForWebContents(wc, params)
  }

  actionContextMenuNodes(session: Session, extensionId: string, activeWc?: WebContents): ExtensionMenuNode[] {
    return this.contextMenus.buildForExtensionAction(session, extensionId, activeWc)
  }

  hasOptionsPage(extensionId: string): boolean {
    const ext = this.defaultSession.extensions.getExtension(extensionId)
    const manifest = ext?.manifest as { options_ui?: { page?: string }; options_page?: string } | undefined
    return !!(manifest?.options_ui?.page || manifest?.options_page)
  }

  openOptionsPage(extensionId: string): boolean {
    const ext = this.defaultSession.extensions.getExtension(extensionId)
    const manifest = ext?.manifest as { options_ui?: { page?: string }; options_page?: string } | undefined
    const page = manifest?.options_ui?.page ?? manifest?.options_page
    if (!ext || typeof page !== 'string' || !page) return false
    const trimmed = page.trim()
    if (!trimmed || trimmed.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return false
    const resolved = URL.parse(trimmed.replace(/^\/+/, ''), `chrome-extension://${ext.id}/`)
    if (!resolved || resolved.protocol !== 'chrome-extension:' || resolved.hostname !== ext.id) return false
    this.host.createTab(resolved.href, true)
    return true
  }

  isUnpacked(extensionId: string): boolean {
    return !!this.findUnpackedById(extensionId)
  }

  list(): ExtensionInfo[] {
    const unpackedById = new Map<string, UnpackedRecord>()
    for (const rec of this.unpacked.values()) {
      if (rec.id) unpackedById.set(rec.id, rec)
    }
    const seenPaths = new Set<string>()
    const result: ExtensionInfo[] = []

    for (const e of this.defaultSession.extensions.getAllExtensions()) {
      const rec = unpackedById.get(e.id)
      const key = `${e.id}@${e.version}`
      let icon = rec ? undefined : this.iconCache.get(key)
      if (icon === undefined) {
        icon = extensionIconDataUrl(e.path, e.manifest) ?? null
        if (!rec) this.iconCache.set(key, icon)
      }
      const base = { id: e.id, name: e.name, version: e.version, ...(icon ? { icon } : {}) }
      if (rec) {
        seenPaths.add(rec.path)
        result.push({ ...base, unpacked: true, path: rec.path })
      } else {
        result.push(base)
      }
    }

    for (const rec of this.unpacked.values()) {
      if (seenPaths.has(rec.path)) continue
      result.push({
        id: unpackedPlaceholderId(rec.path),
        name: rec.fallbackName,
        version: rec.fallbackVersion,
        unpacked: true,
        path: rec.path,
        error: rec.error ?? 'Could not load extension.'
      })
    }

    return result.sort((a, b) => a.name.localeCompare(b.name))
  }

  async pickAndLoadUnpacked(): Promise<UnpackedExtensionResult> {
    const res = await dialog.showOpenDialog(this.host.window(), {
      title: 'Load Unpacked Extension',
      buttonLabel: 'Select',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths[0]) {
      return { extensions: this.list(), canceled: true }
    }
    return this.loadUnpacked(res.filePaths[0])
  }

  private findMatchingUnpackedPath(normalized: string): string | null {
    if (this.unpacked.has(normalized)) return normalized
    let realTarget: string | null = null
    try {
      realTarget = realpathSync(normalized)
    } catch {
      return null
    }
    for (const existingPath of this.unpacked.keys()) {
      try {
        if (realpathSync(existingPath) === realTarget) return existingPath
      } catch {
        /* ignore missing existing path */
      }
    }
    return null
  }

  async loadUnpacked(dirPath: string): Promise<UnpackedExtensionResult> {
    const normalized = normalizeUnpackedPath(dirPath)
    const existingPath = this.findMatchingUnpackedPath(normalized)
    if (existingPath) {
      return this.reloadUnpackedByPath(existingPath)
    }

    const check = validateUnpackedExtensionDir(normalized)
    if (!check.ok) {
      return { extensions: this.list(), error: check.error }
    }
    if (this.hasStoreIdCollision(check.keyId)) {
      return {
        extensions: this.list(),
        error: 'An extension with this ID is already installed. Remove it first to load an unpacked version.'
      }
    }

    this.pendingLifecycleHint.set(normalized, 'install')
    try {
      const loaded = await this.loadIntoSession(this.defaultSession, normalized)
      await this.mirror(this.defaultSession, loaded)
      this.unpacked.set(normalized, {
        path: normalized,
        id: loaded.id,
        fallbackName: loaded.name,
        fallbackVersion: loaded.version
      })
      this.persistUnpacked()
      return { extensions: this.list(), loadedName: loaded.name }
    } catch (err) {
      return { extensions: this.list(), error: formatExtensionError(err) }
    } finally {
      this.pendingLifecycleHint.delete(normalized)
    }
  }

  async reloadUnpacked(id: string): Promise<UnpackedExtensionResult> {
    const rec = this.findUnpackedById(id)
    if (!rec) {
      return { extensions: this.list(), error: 'Only unpacked extensions can be reloaded.' }
    }
    return this.reloadUnpackedByPath(rec.path)
  }

  private async reloadUnpackedByPath(path: string): Promise<UnpackedExtensionResult> {
    const rec = this.unpacked.get(path)
    if (!rec) {
      return { extensions: this.list(), error: 'Unpacked extension not found.' }
    }
    if (rec.id) {
      this.removeFromAllSessions(rec.id)
      rec.id = null
    }

    const check = validateUnpackedExtensionDir(path)
    if (!check.ok) {
      rec.fallbackName = check.fallbackName
      rec.fallbackVersion = check.fallbackVersion
      rec.error = check.error
      return { extensions: this.list(), error: check.error }
    }
    if (this.hasStoreIdCollision(check.keyId, path)) {
      const error = 'An extension with this ID is already installed.'
      rec.fallbackName = check.fallbackName
      rec.fallbackVersion = check.fallbackVersion
      rec.error = error
      return { extensions: this.list(), error }
    }

    this.pendingLifecycleHint.set(path, 'update')
    try {
      const loaded = await this.loadIntoSession(this.defaultSession, path)
      await this.mirror(this.defaultSession, loaded)
      rec.id = loaded.id
      rec.fallbackName = loaded.name
      rec.fallbackVersion = loaded.version
      rec.error = undefined
      return { extensions: this.list(), loadedName: loaded.name, reloaded: true }
    } catch (err) {
      const error = formatExtensionError(err)
      rec.fallbackName = check.fallbackName
      rec.fallbackVersion = check.fallbackVersion
      rec.error = error
      return { extensions: this.list(), error }
    } finally {
      this.pendingLifecycleHint.delete(path)
    }
  }

  getUnpackedPath(id: string): string | null {
    return this.findUnpackedById(id)?.path ?? null
  }

  async remove(id: string): Promise<void> {
    this.contextMenus.onExtensionRemoved(id)
    const unpacked = this.findUnpackedById(id)
    if (unpacked) {
      if (unpacked.id) this.removeFromAllSessions(unpacked.id)
      this.unpacked.delete(unpacked.path)
      this.persistUnpacked()
      return
    }
    for (const session of this.bySession.keys()) {
      if (session === this.defaultSession) continue
      try {
        session.extensions.removeExtension(id)
      } catch {
        /* not loaded there */
      }
    }
    if (!isExtensionId(id)) return
    await uninstallExtension(id, { session: this.defaultSession, extensionsPath: this.extensionsPath })
  }
}

/** What we use of electron-chrome-extensions' PopupView (it isn't exported). */
interface ActionPopup {
  browserWindow?: Electron.BrowserWindow
  parent: Electron.BaseWindow
  extensionId: string
  anchorRect: Electron.Rectangle
  alignment?: string
  on(event: 'will-move', listener: (position: Electron.Point) => void): void
  setSize(rect: Partial<Electron.Rectangle>): void
}

const PROTON_PASS_ID = 'ghmbeldphafepmbegfdlkpapadhbakde'
const POPUP_GAP = 8

function fitPopup(popup: ActionPopup): void {
  const win = popup.browserWindow
  if (!win) return
  const proton = popup.extensionId === PROTON_PASS_ID
  const setSize = popup.setSize.bind(popup)

  function geometry() {
    const parent = popup.parent.getContentBounds()
    const a = popup.anchorRect
    const x = Math.round(parent.x + a.x)
    const y = Math.round(parent.y + a.y)
    const work = screen.getDisplayNearestPoint({
      x: Math.round(x + a.width / 2), y: Math.round(y + a.height / 2)
    }).workArea
    return { parent, work, x, y, right: Math.round(x + a.width), bottom: Math.round(y + a.height) }
  }

  popup.setSize = ({ width = 0, height = 0 }) => {
    // Ignore the library's post-load 25×25 reset and partial layout reports.
    if (win.isDestroyed() || popup.parent.isDestroyed() || width <= 25 || height <= 25) return
    const { work } = geometry()
    setSize({
      width: Math.min(work.width - 2 * POPUP_GAP, proton ? Math.max(600, width) : width),
      height: Math.min(work.height - 2 * POPUP_GAP, proton ? Math.max(430, height) : height)
    })
  }

  // PopupView emits this mutable position before applying each preferred size.
  popup.on('will-move', position => {
    if (win.isDestroyed() || popup.parent.isDestroyed()) return
    const { parent, work, x, y, right, bottom } = geometry()
    const { width, height } = win.getBounds()
    // Prefer the browser's visible content, then use the display for small windows.
    function limits(start: number, length: number, edge: number, span: number, size: number) {
      const min = Math.max(start, edge) + POPUP_GAP
      const max = Math.min(start + length, edge + span) - size - POPUP_GAP
      return min <= max ? [min, max] : [edge + POPUP_GAP, edge + span - size - POPUP_GAP]
    }
    const [left, lastX] = limits(parent.x, parent.width, work.x, work.width, width)
    const [top, lastY] = limits(parent.y, parent.height, work.y, work.height, height)
    const above = y - height - POPUP_GAP
    const below = bottom + POPUP_GAP
    const preferAbove = popup.alignment?.includes('top')
    let py = preferAbove ? above : below
    if (py < top || py > lastY) py = preferAbove ? below : above
    let px = popup.alignment?.includes('right') ? x : right - width
    if (py < top || py > lastY) {
      // Neither vertical side fits. Keep the trigger reachable beside the popup.
      if (right + POPUP_GAP <= lastX) px = right + POPUP_GAP
      else if (x - width - POPUP_GAP >= left) px = x - width - POPUP_GAP
      py = preferAbove ? above : below
    }
    position.x = Math.max(left, Math.min(lastX, px))
    position.y = Math.max(top, Math.min(lastY, py))
  })

  // Pass copies its viewport into CSS on startup. Seed its declared dimensions
  // before its first layout so a transient narrow view cannot become permanent.
  if (proton) popup.setSize({ width: 600, height: 430 })
}
