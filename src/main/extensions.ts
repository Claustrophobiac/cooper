import { dialog } from 'electron'
import type { BaseWindow, ContextMenuParams, MenuItem, Session, WebContents } from 'electron'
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
    const ext = new ElectronChromeExtensions({
      session,
      async createTab(details) {
        const wc = host.createTab(details.url ?? 'about:blank', details.active !== false)
        if (!wc) throw new Error('Could not create tab')
        return [wc, host.window()]
      },
      selectTab: (wc) => host.selectTab(wc),
      removeTab: (wc) => host.removeTab(wc)
    })
    this.bySession.set(session, ext)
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
