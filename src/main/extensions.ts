import { BrowserWindow, dialog } from 'electron'
import type { BaseWindow, ContextMenuParams, MenuItem, Session, WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, uninstallExtension } from 'electron-chrome-web-store'
import type { ExtensionInfo } from '../shared/types'

/** How extensions' chrome.tabs calls reach Cooper's trails. */
export interface TabHost {
  window: () => BaseWindow
  /** chrome.tabs.create → a new page in the trail. Must return its live page. */
  createTab(url: string, active: boolean): WebContents | null
  /** chrome.tabs.update({ active: true }) */
  selectTab(wc: WebContents): void
  /** chrome.tabs.remove */
  removeTab(wc: WebContents): void
}

/**
 * Chrome extension support: the chrome.* APIs (electron-chrome-extensions)
 * and installing from the Chrome Web Store (electron-chrome-web-store), in
 * every session pages use. Extensions live in one folder shared by all.
 */
export class Extensions {
  private bySession = new Map<Session, ElectronChromeExtensions>()
  private extensionWindows = new WeakSet<BaseWindow>()

  constructor(
    private host: TabHost,
    private extensionsPath: string,
    private defaultSession: Session
  ) {}

  async init(): Promise<void> {
    // The sidebar shows extension buttons, which load icons over crx://.
    ElectronChromeExtensions.handleCRXProtocol(this.defaultSession)
    await this.ensure(this.defaultSession, true)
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
    this.registerBrowserAliasPreload(session)
    this.bySession.set(session, ext)
    ext.on('browser-action-popup-created', (popup: ActionPopup) => fitPopup(popup))
    // An install from the store lands in one session; mirror it into the rest.
    session.extensions.on('extension-loaded', (_e, loaded) => this.mirror(session, loaded))
    if (!primary) {
      for (const e of this.defaultSession.extensions.getAllExtensions()) {
        if (!session.extensions.getExtension(e.id)) {
          await session.extensions.loadExtension(e.path).catch((err) => console.error('[extensions] load', err))
        }
      }
    }
    try {
      await installChromeWebStore({
        session,
        extensionsPath: this.extensionsPath,
        // One updater is enough; every session reads the same folder.
        autoUpdate: primary,
        // Chrome asks before a store page installs anything; so do we.
        beforeInstall: (details) => this.confirmInstall(details.localizedName, details.manifest.permissions)
      })
    } catch (err) {
      console.error('[extensions] web store setup failed', err)
    }
  }

  private registerBrowserAliasPreload(session: Session): void {
    const filePath = join(__dirname, '../preload/extension-browser.js')
    if (!existsSync(filePath)) {
      console.error('[extensions] browser alias preload missing at', filePath)
      return
    }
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
    const popupWin = new BrowserWindow({
      width: typeof details.width === 'number' ? Math.max(200, Math.round(details.width)) : isPopup ? 520 : 960,
      height: typeof details.height === 'number' ? Math.max(200, Math.round(details.height)) : isPopup ? 680 : 720,
      x: typeof details.left === 'number' ? Math.round(details.left) : undefined,
      y: typeof details.top === 'number' ? Math.round(details.top) : undefined,
      show: details.focused !== false,
      autoHideMenuBar: true,
      webPreferences: {
        session,
        sandbox: true,
        contextIsolation: true
      }
    })
    this.extensionWindows.add(popupWin)
    if (details.focused === false) popupWin.showInactive()
    if (details.state === 'maximized') popupWin.maximize()
    else if (details.state === 'minimized') popupWin.minimize()
    else if (details.state === 'fullscreen') popupWin.setFullScreen(true)

    ext.addTab(popupWin.webContents, popupWin)
    const url = Array.isArray(details.url) ? details.url[0] : details.url
    if (url) void popupWin.loadURL(url)
    return popupWin
  }

  private async confirmPermissions(
    name: string,
    permissions: { permissions?: string[]; origins?: string[] }
  ): Promise<boolean> {
    if (process.env.COOPER_E2E === '1') return true
    const items = [...(permissions.permissions ?? []), ...(permissions.origins ?? [])]
    const { response } = await dialog.showMessageBox(this.host.window(), {
      type: 'question',
      message: `Allow “${name}” additional permissions?`,
      detail: items.length ? `It wants access to: ${items.join(', ')}` : undefined,
      buttons: ['Allow', 'Deny'],
      defaultId: 0,
      cancelId: 1
    })
    return response === 0
  }

  private mirror(from: Session, loaded: Electron.Extension): void {
    for (const session of this.bySession.keys()) {
      if (session === from || session.extensions.getExtension(loaded.id)) continue
      session.extensions.loadExtension(loaded.path).catch((err) => console.error('[extensions] mirror', err))
    }
  }

  private async confirmInstall(
    name: string,
    permissions: unknown[] | undefined
  ): Promise<{ action: 'allow' | 'deny' }> {
    // Automated end-to-end runs can't click a native dialog.
    if (process.env.COOPER_E2E === '1') return { action: 'allow' }
    const perms = (permissions ?? []).filter((p): p is string => typeof p === 'string')
    const { response } = await dialog.showMessageBox(this.host.window(), {
      type: 'question',
      message: `Add “${name}”?`,
      detail: perms.length ? `It can use: ${perms.join(', ')}` : undefined,
      buttons: ['Add Extension', 'Cancel'],
      defaultId: 0,
      cancelId: 1
    })
    return { action: response === 0 ? 'allow' : 'deny' }
  }

  addTab(wc: WebContents): void {
    this.bySession.get(wc.session)?.addTab(wc, this.host.window())
  }

  selectTab(wc: WebContents): void {
    this.bySession.get(wc.session)?.selectTab(wc)
  }

  contextMenuItems(wc: WebContents, params: ContextMenuParams): MenuItem[] {
    return this.bySession.get(wc.session)?.getContextMenuItems(wc, params) ?? []
  }

  list(): ExtensionInfo[] {
    return this.defaultSession.extensions
      .getAllExtensions()
      .map((e) => ({ id: e.id, name: e.name, version: e.version }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async remove(id: string): Promise<void> {
    for (const session of this.bySession.keys()) {
      if (session === this.defaultSession) continue
      try {
        session.extensions.removeExtension(id)
      } catch {
        /* not loaded there */
      }
    }
    await uninstallExtension(id, { session: this.defaultSession, extensionsPath: this.extensionsPath })
  }
}

/** What we use of electron-chrome-extensions' PopupView (it isn't exported). */
interface ActionPopup {
  browserWindow?: Electron.BrowserWindow
  setSize(rect: Partial<Electron.Rectangle>): void
}

/**
 * Keeps extension popups at the size their page asks for. Some popups (Proton
 * Pass) size themselves to whatever the window is, so they copy any size the
 * window passes through: the library's 25×25 shrink after load, or the
 * window's 800×600 default before the first size report lands. Chrome never
 * shows them either, so: skip the shrink, and when a page copies the window's
 * old size, put the window back and have the page measure again.
 */
function fitPopup(popup: ActionPopup): void {
  const setSize = popup.setSize.bind(popup)
  let wanted: Partial<Electron.Rectangle> | null = null
  let stale: Electron.Rectangle | null = null
  popup.setSize = (rect) => {
    const win = popup.browserWindow
    const reported = (popup as unknown as { usingPreferredSize?: boolean }).usingPreferredSize
    if (!win || win.isDestroyed() || !reported) return setSize(rect)
    if (rect.width === 25 && rect.height === 25) return
    if (wanted && stale && rect.width === stale.width && rect.height === stale.height) {
      setSize(wanted)
      setTimeout(() => {
        if (!win.isDestroyed()) void win.webContents.executeJavaScript("dispatchEvent(new Event('resize'))").catch(() => {})
      }, 50)
      return
    }
    stale = win.getContentBounds()
    wanted = rect
    setSize(rect)
  }
}
