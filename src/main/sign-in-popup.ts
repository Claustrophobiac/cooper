import { BaseWindow, WebContentsView, type WebContents, type WindowOpenHandlerResponse } from 'electron'
import type { LinkPeekState, LinkPeekStep } from '../shared/types'
import { LINK_PEEK_FALLBACK_MS, peekRect } from './peek-frame'
import { mailbox } from './mail-accounts'
import { isAuthUrl, siteOf } from './detour'
import { HARDENED_POPUP_WINDOW_OPTIONS, isAllowedWindowOpenUrl, isHttpUrl } from './url-policy'
import { formatPopupWindowTitle } from './popup-title'
import { unwrapBlobUrl } from './link-initiator'

function gmail(raw: string): URL | null {
  const u = URL.parse(raw)
  return u?.origin === 'https://mail.google.com' && !u.username && !u.password && u.pathname.startsWith('/mail/') ? u : null
}

// Only transfer an inbox, never a compose window, message, callback or arbitrary redirect.
export function inboxTarget(source: string, destination: string): string | null {
  const root = mailbox(destination)
  if (root && mailbox(source) && !gmail(source) && new URL(source).origin === new URL(destination).origin &&
      [root, root + 'inbox', root + 'inbox/'].includes(destination)) return root + 'inbox'
  const u = gmail(destination)
  if (!gmail(source) || !u || (u.hash && u.hash !== '#inbox')) return null
  if ([...u.searchParams.keys()].some(k => !['authuser', 'pli', 'ogbl'].includes(k))) return null
  if (/^\/mail\/u\/\d+\/?$/.test(u.pathname)) return u.origin + u.pathname + u.hash
  const account = u.searchParams.get('authuser')
  if (u.pathname === '/mail/' && account && /^\d+$/.test(account)) {
    return u.origin + '/mail/u/' + account + '/' + u.hash
  }
  return null
}

export function signInRequest(raw: string, hosts: readonly string[]): boolean {
  const u = URL.parse(raw)
  if (!u || !isAuthUrl(raw, hosts)) return false
  return !/(^|\.)(stripe\.com|paypal\.com|hcaptcha\.com|challenges\.cloudflare\.com)$/.test(u.hostname) &&
    !/\/(checkout|payment|3ds|threeds|3d_secure|recaptcha)([./_-]|$)/i.test(u.pathname)
}

export function sheetBounds(r: Electron.Rectangle, full: boolean) {
  const area = peekRect(r)
  const width = Math.min(full ? area.width : 480, Math.max(1, r.width - 32))
  const height = Math.min(full ? area.height : 680, Math.max(1, r.height - 76))
  return { width, height, x: Math.floor((r.width - width) / 2), y: Math.max(52, Math.floor((r.height - height) / 2)) }
}

interface Host {
  shell(reload: () => void): WebContentsView
  theme(): Pick<LinkPeekState, 'hue' | 'vivid' | 'colorway' | 'reduceMotion' | 'pageRadius'>
  paint(view: WebContentsView, state: LinkPeekState): void
  snapshot(view: WebContentsView, width: number): Promise<string | null>
  backdrop(owner: WebContents): Promise<string | null>
  parent: BaseWindow
  extensions: { addTab(page: WebContents): void; selectTab(page: WebContents): void; mayOpen(page: WebContents, url: string): boolean }
  attach(view: WebContentsView): void
  changed(): void
  account(url: string): void
  path(url: string, initiatorUrl?: string): void
  native(): boolean
  hosts(): readonly string[]
}

const pending = new Map<WebContents, SignIn>()
export function hasSignIn(wc: WebContents) { return pending.has(wc) }
export function signInLayer(view: WebContentsView) {
  for (const flow of pending.values()) {
    if (flow.shell === view) return 5.1
    if (flow.view === view) return 5.2
  }
}
export function layoutSignIns(active: WebContents | undefined, bounds: Electron.Rectangle) {
  for (const [owner, flow] of pending) flow.layout(owner === active ? bounds : undefined)
}
export function signInPage(owner?: WebContents) {
  return owner && pending.get(owner)?.visiblePage()
}

// Each sheet has a separate trusted Peek renderer. Route its toolbar and
// animation acknowledgements by sender, independent of the current tab.
export function signInControl(sender: WebContents, name: string, args: unknown[]) {
  for (const flow of pending.values()) {
    if (flow.shell.webContents !== sender) continue
    flow.control(name, args)
    return true
  }
  return false
}

class SignIn {
  readonly shell: WebContentsView
  private phase: LinkPeekState['phase'] = 'opening'
  private seq = 1
  private waiting?: LinkPeekStep
  private timer?: ReturnType<typeof setTimeout>
  private backdrop: string | null = null
  private snapshot: string | null = null
  private readonly page: WebContents
  private bounds?: Electron.Rectangle
  private external?: BaseWindow
  private origin = ''
  /** The page really in the sheet. Until one arrives, the opener can still draw there. */
  private committed = ''
  private progress = 0.12
  private readonly source: string
  private readonly full: boolean
  private readonly provider: string
  private fallback = false
  private inboxAfterClose?: string

  constructor(private host: Host, private owner: WebContents, readonly view: WebContentsView, url: string) {
    this.source = owner.getURL()
    this.provider = siteOf(url)
    this.full = (!!gmail(this.source) && URL.parse(url)?.origin === 'https://accounts.google.com') ||
      (!!mailbox(this.source) && !gmail(this.source) && ['login.microsoftonline.com', 'login.live.com', 'login.microsoft.com'].includes(new URL(url).hostname))
    this.page = view.webContents
    host.extensions.addTab(this.page)
    pending.set(owner, this)
    owner.once('destroyed', this.dispose)
    this.page.once('destroyed', this.dismiss)
    this.page.on('render-process-gone', this.cancel)
    this.shell = host.shell(() => this.draw())
    this.shell.setBorderRadius(host.theme().pageRadius)
    const ui = this.shell.webContents
    ui.setWindowOpenHandler(() => ({ action: 'deny' }))
    ui.on('will-navigate', event => event.preventDefault())
    for (const wc of [ui, this.page]) wc.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && !key.isComposing && (key.key === 'Escape' ||
        ((process.platform === 'darwin' ? key.meta : key.control) && key.key.toLowerCase() === 'w'))) {
        event.preventDefault()
        void this.dismiss()
      }
    })
    const updateExternalTitle = (rawUrl: string, pageTitle?: string) => {
      if (!this.external || this.external.isDestroyed()) return
      this.external.setTitle(
        formatPopupWindowTitle({
          url: rawUrl,
          pageTitle: pageTitle ?? (this.page.isDestroyed() ? '' : this.page.getTitle()),
          openerUrl: this.source
        })
      )
    }
    const update = (raw: string) => {
      this.committed = raw
      // A blank sheet belongs to its opener. Naming the address still loading would put
      // a trusted name on whatever the opener writes there.
      const u = URL.parse(unwrapBlobUrl(!raw || /^about:blank(?:[?#]|$)/i.test(raw) ? this.source : raw))
      this.origin = u && /^https?:$/.test(u.protocol) ? u.origin : 'Sign in'
      updateExternalTitle(raw)
      this.draw()
    }
    update('')
    this.page.on('page-title-updated', (_, title) => {
      updateExternalTitle(this.committed, title)
    })
    this.page.on('did-navigate', (_, href) => {
      this.progress = Math.max(this.progress, 0.45)
      update(href)
      host.changed()
    })
    this.page.on('did-navigate-in-page', (_, href, main) => { if (main) { update(href); this.finish() } })
    this.page.on('did-start-loading', () => { this.progress = 0.12; this.draw() })
    this.page.on('dom-ready', () => this.bump(0.75))
    this.page.on('did-frame-finish-load', (_, main) => { if (main) this.bump(0.9) })
    this.page.on('did-stop-loading', () => { this.draw(); this.finish() })
    this.page.on('did-fail-load', (_, code, _message, _url, main) => {
      if (main && code !== -3) this.popOut()
    })
    this.page.on('enter-html-full-screen', () => this.popOut())
    this.page.setWindowOpenHandler(({ url, disposition, postBody, referrer }) => {
      if (!isAllowedWindowOpenUrl(url, {
        allowBlank: true,
        allowWebBlob: true,
        canOpenExtension: u => host.extensions.mayOpen(this.page, u)
      })) return { action: 'deny' }
      if (postBody || disposition === 'new-window' || isAuthUrl(url, host.hosts())) {
        return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
      }
      if (isHttpUrl(url)) host.path(url, referrer?.url || this.page.getURL())
      return { action: 'deny' }
    })
    ui.on('render-process-gone', () => this.popOut())
    ui.on('did-fail-load', () => this.popOut())
    host.changed()
  }

  private finish() {
    if (this.phase === 'closing' || this.page.isDestroyed() || this.owner.isDestroyed() || this.owner.getURL() !== this.source || pending.get(this.owner) !== this) return
    const href = this.page.getURL()
    const target = this.full && inboxTarget(this.source, href)
    if (target) {
      this.inboxAfterClose = target
      void this.dismiss()
      return
    }
    // Keep unfamiliar SSO hops, errors and callbacks in the original renderer.
    // Only hand off clear, unrelated browsing destinations.
    const u = URL.parse(href)
    if (u && /^https?:$/.test(u.protocol) && siteOf(href) !== this.provider &&
        siteOf(href) !== siteOf(this.source) && !isAuthUrl(href, this.host.hosts()) &&
        !u.search && !u.hash && !u.username && !u.password && !/error|denied|failed|consent|challenge|redirect|return/i.test(u.pathname) &&
        this.page.navigationHistory.canGoBack() && this.page.getTitle() && !this.page.isLoadingMainFrame()) {
      this.host.path(href)
      this.cancel()
    }
  }

  visiblePage() { return this.bounds && !this.page.isDestroyed() ? this.page : undefined }

  control(name: string, args: unknown[]) {
    if (name === 'linkPeekSettled') {
      if (args[0] === this.seq && args[1] === this.waiting) this.settle()
      return
    }
    if (!this.bounds || this.phase === 'closing' || this.page.isDestroyed()) return
    const history = this.page.navigationHistory
    if (name === 'closeLinkPeek') void this.dismiss()
    if (name === 'expandLinkPeek') this.popOut()
    if (name === 'linkPeekBack' && history.canGoBack()) history.goBack()
    if (name === 'linkPeekForward' && history.canGoForward()) history.goForward()
    if (name === 'linkPeekReload') this.page.reload()
  }

  private wait(step: LinkPeekStep) {
    clearTimeout(this.timer)
    this.waiting = step
    this.timer = setTimeout(() => this.settle(), LINK_PEEK_FALLBACK_MS[step])
  }

  private settle() {
    if (this.host.parent.isDestroyed()) return this.dispose()
    clearTimeout(this.timer)
    const step = this.waiting
    this.waiting = undefined
    if (step === 'opened') {
      this.phase = 'open'
      if (this.bounds) this.showPage()
      this.draw()
    } else if (step === 'snapshot') {
      this.host.parent.contentView.removeChildView(this.view)
      this.wait('closed')
    } else if (step === 'closed') this.cancel()
  }

  private bump(to: number) {
    if (this.progress >= to) return
    this.progress = to
    this.draw()
  }

  private draw() {
    if (!this.bounds || !this.shell.webContents || this.shell.webContents.isDestroyed()) return
    const history = this.page.isDestroyed() ? null : this.page.navigationHistory
    this.host.paint(this.shell, {
      ...this.host.theme(), signIn: true, open: true, seq: this.seq, phase: this.phase,
      rect: sheetBounds(this.bounds, this.full), url: this.origin, title: this.origin,
      favicon: null, backdrop: this.backdrop, snapshot: this.snapshot,
      loading: !!history && this.page.isLoading(), progress: this.progress, canGoBack: !!history?.canGoBack(),
      canGoForward: !!history?.canGoForward()
    })
  }

  private showPage() {
    if (this.page.isDestroyed()) return
    this.host.attach(this.view)
    if (this.host.parent.isFocused()) this.page.focus()
  }

  layout(rect?: Electron.Rectangle) {
    if (this.external) return
    if (!rect) {
      if (this.bounds) {
        this.host.parent.contentView.removeChildView(this.view)
        this.host.parent.contentView.removeChildView(this.shell)
        this.bounds = undefined
      }
      return
    }
    const opening = !this.bounds
    this.bounds = rect
    if (this.fallback) return this.popOut()
    const b = sheetBounds(rect, this.full)
    this.shell.setBounds(rect)
    if (!this.page.isDestroyed()) {
      this.view.setBounds({ x: rect.x + b.x, y: rect.y + b.y, width: b.width, height: b.height })
      this.view.setBorderRadius(14)
    }
    if (opening) {
      if (!this.page.isDestroyed()) this.host.extensions.selectTab(this.page)
      this.host.attach(this.shell)
      if (this.phase === 'opening' && this.host.theme().reduceMotion) this.phase = 'open'
      if (this.phase === 'open') this.showPage()
      else if (this.phase === 'opening') this.wait('opened')
      void this.host.backdrop(this.owner).then(image => {
        if (!this.bounds || this.phase === 'closing') return
        this.backdrop = image
        this.draw()
      })
    }
    this.draw()
  }

  // Keep the live view until the shared Peek frame has painted its stand-in.
  // A provider that closes itself has already released its renderer.
  private dismiss = async () => {
    if (pending.get(this.owner) !== this || this.phase === 'closing') return
    // Electron can destroy the parent before the popup emits destroyed.
    if (this.host.parent.isDestroyed()) return this.dispose()
    if (!this.bounds || this.host.theme().reduceMotion || this.phase === 'opening') return this.cancel()
    this.phase = 'closing'
    this.seq++
    this.wait('closed')
    if (!this.page.isDestroyed()) {
      this.snapshot = await this.host.snapshot(this.view, this.view.getBounds().width)
      if (this.host.parent.isDestroyed()) return this.dispose()
    }
    if (!this.bounds || pending.get(this.owner) !== this) return this.cancel()
    if (this.snapshot) this.wait('snapshot')
    else {
      this.host.parent.contentView.removeChildView(this.view)
      this.wait('closed')
    }
    this.draw()
  }

  private popOut() {
    if (this.external || this.phase === 'closing' || this.page.isDestroyed() || pending.get(this.owner) !== this) return
    if (!this.bounds) { this.fallback = true; return }
    clearTimeout(this.timer)
    this.waiting = undefined
    this.layout()
    this.view.setBorderRadius(0)
    const win = this.external = new BaseWindow({
      width: 520,
      height: 720,
      title: formatPopupWindowTitle({
        url: this.committed,
        pageTitle: this.page.getTitle(),
        openerUrl: this.source
      }),
      autoHideMenuBar: true
    })
    win.removeMenu()
    win.contentView.addChildView(this.view)
    const resize = () => {
      const { width, height } = win.getContentBounds()
      this.view.setBounds({ x: 0, y: 0, width, height })
    }
    resize()
    win.on('resize', resize)
    win.once('closed', this.cancel)
    this.page.focus()
  }

  private cancel = () => {
    if (pending.get(this.owner) !== this) return
    this.dispose()
    if (!this.page.isDestroyed()) this.page.close()
    if (this.inboxAfterClose && !this.owner.isDestroyed() && this.owner.getURL() === this.source) {
      this.host.account(this.inboxAfterClose)
    }
  }

  private dispose = () => {
    if (pending.get(this.owner) !== this) return
    clearTimeout(this.timer)
    this.waiting = undefined
    this.owner.off('destroyed', this.dispose)
    const visible = !!this.bounds
    if (!this.host.parent.isDestroyed()) this.layout()
    pending.delete(this.owner)
    if (this.external && !this.external.isDestroyed()) {
      this.external.off('closed', this.cancel)
      this.external.destroy()
    }
    if (this.shell.webContents && !this.shell.webContents.isDestroyed()) this.shell.webContents.close()
    if (this.host.parent.isDestroyed()) return
    if (visible && !this.owner.isDestroyed()) {
      this.host.extensions.selectTab(this.owner)
      if (this.host.parent.isFocused()) this.owner.focus()
    }
    this.host.changed()
  }
}

/** Whether a view shows a file from the computer, including pages that file made itself. */
function showsLocalFile(wc: WebContents): boolean {
  return /^(blob:)?file:/i.test(wc.getURL()) || wc.mainFrame?.origin === 'file://'
}

export function popupPolicy(opener: WebContents, host: Host) {
  return ({ url, disposition, postBody }: Electron.HandlerDetails): WindowOpenHandlerResponse | undefined => {
    if (!host.extensions.mayOpen(opener, url)) return { action: 'deny' }
    if (showsLocalFile(opener)) {
      if (!postBody && disposition !== 'new-window') return
      // A local page and its popup could send each other to other files and read them.
      if (/^(https?|file):/i.test(url)) host.path(url)
      return { action: 'deny' }
    }
    const allowedPopup = isAllowedWindowOpenUrl(url, {
      allowBlank: true,
      allowWebBlob: true,
      canOpenExtension: u => host.extensions.mayOpen(opener, u)
    })
    if (disposition !== 'background-tab') {
      const target = !postBody && inboxTarget(opener.getURL(), url)
      if (target) {
        host.account(target)
        return { action: 'deny' }
      }
      if (isAuthUrl(url, host.hosts())) {
        if (!allowedPopup) return { action: 'deny' }
        if (host.native() || !signInRequest(url, host.hosts()) || pending.has(opener)) {
          return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
        }
        return { action: 'allow', createWindow(options) {
          const view = new WebContentsView(options)
          new SignIn(host, opener, view, url)
          return view.webContents
        } }
      }
    }
    if (postBody) {
      return allowedPopup
        ? { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
        : { action: 'deny' }
    }
  }
}
