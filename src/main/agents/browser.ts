import { randomBytes } from 'node:crypto'
import { BaseWindow, WebContentsView, screen, session, type Session, type WebContents, type WebFrameMain } from 'electron'
import type { AgentClient, BrowserRequest } from '../../shared/agent-protocol'
import type { AgentTabSummary } from '../../shared/types'
import { AgentError } from './server'
import { pageAddress, redactPage, redactUrl } from './redact'
import {
  AGENT_WORLD_ID,
  FRAME_INDEX_SCRIPT,
  buildAnnotateOverlayScript,
  buildFillScript,
  buildFramePointScript,
  buildMeasureTargetScript,
  buildPreparePointerScript,
  buildQueryScript,
  buildScrollScript,
  buildSnapshotScript,
  buildWaitProbeScript,
  isAllowedAgentUrl,
  sanitizeAgentUrl
} from './browser-scripts'
import {
  MOBILE_USER_AGENT,
  VIEWPORT_PRESETS,
  extractSafeContentType,
  formatConsoleEntry,
  originOfHttpUrl,
  resolveViewport,
  sanitizeNetworkUrl,
  type ConsoleLevel,
  type ConsoleLogEntry,
  type NetworkLogEntry,
  type ViewportSpec
} from './devtools'

const MAX_TABS = 8
const MAX_LOGS = 200
const LOAD_TIMEOUT_MS = 15000
const SCRIPT_TIMEOUT_MS = 10000
/** Embedded frames are extra detail, so a stuck one is skipped quickly. */
const FRAME_TIMEOUT_MS = 2000
const MAX_FRAMES = 12
const MAX_FRAME_ELEMENTS = 60
const MAX_FRAME_TEXT = 4000
const SCREENSHOT_MAX_WIDTH = 1280

export interface AuthenticatedTabContext {
  session: Session
  origin: string
  allowedOrigins?: string[]
}

/** Applies Cooper's own privacy setup to agent sessions and pages. */
export interface AgentPrivacy {
  /** Resolves once the session is safe to browse with. A rejection keeps the tab closed. */
  session: (ses: Session) => Promise<void>
  page: (wc: WebContents) => void
}

interface AgentTab {
  id: string
  ownerId: string
  ownerName: string
  authenticatedOrigin: string | null
  authenticatedOrigins: Set<string> | null
  blockedRedirectOrigin: string | null
  viewport: ViewportSpec
  defaultUserAgent: string
  consoleLogs: ConsoleLogEntry[]
  networkLogs: NetworkLogEntry[]
  view: WebContentsView
  loading: boolean
  /** Frames named f1, f2, … by the last snapshot. */
  frames: WebFrameMain[]
}

const ELECTRON_KEY_MAP: Record<string, string> = {
  Enter: 'Return',
  Return: 'Return',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Space: 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
}

const KEY_CODES: Record<string, number> = {
  Enter: 13, Return: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, Space: 32,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, End: 35, Home: 36, PageUp: 33, PageDown: 34
}
const MODIFIER_BITS = { alt: 1, control: 2, meta: 4, shift: 8 }

type KeyModifier = keyof typeof MODIFIER_BITS

/**
 * Attaches the DevTools protocol for one action. It does two things Electron's own calls can't:
 * send input to frames in another process, and draw a page whose window is covered.
 */
async function withDevTools(wc: WebContents, act: (send: (method: string, params: object) => Promise<unknown>) => Promise<void>): Promise<void> {
  const attached = wc.debugger.isAttached()
  if (!attached) wc.debugger.attach('1.3')
  try {
    await act((method, params) => wc.debugger.sendCommand(method, params))
  } finally {
    if (!attached && !wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach()
  }
}

function abortError() {
  return new AgentError('Agent operation stopped.')
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Settles any promise early when the agent stops or time runs out. */
function within<T>(work: Promise<T>, signal: AbortSignal, timeoutMs: number, onTimeout: () => T): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      settle()
    }
    const onAbort = () => finish(() => reject(abortError()))
    const timer = setTimeout(() => finish(() => {
      try { resolve(onTimeout()) } catch (error) { reject(error) }
    }), timeoutMs)
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(value => finish(() => resolve(value)), error => finish(() => reject(error)))
  })
}

/**
 * Waits for the main frame. A page that is still fetching at the deadline is stopped and used as is,
 * because Electron queues scripts until loading ends.
 */
async function waitForLoad(wc: WebContents, signal: AbortSignal, timeoutMs = LOAD_TIMEOUT_MS, stopAtDeadline = true): Promise<void> {
  if (signal.aborted) throw abortError()
  if (wc.isDestroyed()) throw new AgentError('Agent tab was closed.')
  if (!wc.isLoadingMainFrame()) return
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const done = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (!wc.isDestroyed()) {
        wc.removeListener('did-stop-loading', onStop)
        wc.removeListener('did-fail-load', onFail)
        wc.removeListener('destroyed', onDestroyed)
      }
      if (error) reject(error)
      else resolve()
    }
    const onStop = () => done()
    const onFail = (_e: Electron.Event, code: number, desc: string, _url: string, isMainFrame: boolean) => {
      if (!isMainFrame || code === -3) return
      done(new AgentError(`Page failed to load (${desc || code}).`))
    }
    const onDestroyed = () => done(new AgentError('Agent tab was closed.'))
    const onAbort = () => done(abortError())
    const timer = setTimeout(() => {
      done()
      if (stopAtDeadline && !wc.isDestroyed()) wc.stop()
    }, timeoutMs)
    wc.on('did-stop-loading', onStop)
    wc.on('did-fail-load', onFail)
    wc.once('destroyed', onDestroyed)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function settleAfterInteraction(wc: WebContents, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw abortError()
  if (wc.isDestroyed()) return
  let started = wc.isLoadingMainFrame()
  const onStart = () => { started = true }
  wc.on('did-start-loading', onStart)
  try {
    await waitMs(120, signal)
  } finally {
    if (!wc.isDestroyed()) wc.removeListener('did-start-loading', onStart)
  }
  if ((started || (!wc.isDestroyed() && wc.isLoadingMainFrame())) && !wc.isDestroyed()) {
    await waitForLoad(wc, signal, LOAD_TIMEOUT_MS)
  }
}

/** Upgrading an approved site to HTTPS stays on the same site. */
function allowsOrigin(allowed: Set<string>, origin: string | null): boolean {
  return !!origin && (allowed.has(origin) || (origin.startsWith('https://') && allowed.has(origin.replace('https://', 'http://'))))
}

function pointAt(wc: WebContents, target: { x: number; y: number }): { x: number; y: number } {
  const zoom = wc.getZoomFactor()
  return { x: Math.round(target.x * zoom), y: Math.round(target.y * zoom) }
}

function unwrap<T>(result: unknown): T {
  if (result && typeof result === 'object' && 'error' in result && typeof result.error === 'string') {
    throw new AgentError(result.error.slice(0, 300))
  }
  return result as T
}

type PointerTarget = { x: number; y: number; tag: string; role: string; name: string }
type PageSnapshot = {
  viewport: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number }
  elements: unknown[]
  text: string
  truncated: boolean
}

function pushRing<T>(arr: T[], entry: T): void {
  arr.push(entry)
  if (arr.length > MAX_LOGS) arr.splice(0, arr.length - MAX_LOGS)
}

export class AgentBrowser {
  private host: BaseWindow | null = null
  private clientSessions = new Map<string, { partition: string; ses: Session }>()
  private tabs = new Map<string, AgentTab>()
  private webContentsToTab = new Map<number, AgentTab>()
  private watchedTabId: string | null = null

  constructor(
    private privacy: AgentPrivacy,
    private onChange: () => void,
    private onTabClosed?: (tabId: string, view: WebContentsView) => void
  ) {}

  get hasTabs(): boolean {
    return this.tabs.size > 0
  }

  get watchingId(): string | null {
    return this.watchedTabId
  }

  ownsWebContents(wcId: number): boolean {
    return this.webContentsToTab.has(wcId)
  }

  recordNetworkEvent(
    details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails
  ): void {
    const wcId = details.webContentsId
    if (wcId === undefined) return
    const tab = this.webContentsToTab.get(wcId)
    if (!tab) return
    const url = sanitizeNetworkUrl(details.url)
    if (!url) return
    const entry: NetworkLogEntry = 'statusCode' in details
      ? {
          timestamp: Math.round(details.timestamp || Date.now()),
          method: details.method || 'GET',
          url,
          resourceType: details.resourceType || 'other',
          statusCode: details.statusCode,
          ...(details.fromCache ? { fromCache: true } : {}),
          ...(() => {
            const ct = extractSafeContentType(details.responseHeaders)
            return ct ? { contentType: ct } : {}
          })()
        }
      : {
          timestamp: Math.round(details.timestamp || Date.now()),
          method: details.method || 'GET',
          url,
          resourceType: details.resourceType || 'other',
          statusCode: 0,
          error: details.error
        }
    pushRing(tab.networkLogs, entry)
  }

  listTabs(): AgentTabSummary[] {
    const out: AgentTabSummary[] = []
    for (const tab of this.tabs.values()) {
      if (tab.view.webContents.isDestroyed()) continue
      out.push({
        id: tab.id,
        title: tab.view.webContents.getTitle() || '',
        url: sanitizeAgentUrl(tab.view.webContents.getURL()),
        loading: tab.loading,
        ownerId: tab.ownerId,
        ownerName: tab.ownerName,
        ...(tab.authenticatedOrigin ? { authenticatedOrigin: tab.authenticatedOrigin } : {})
      })
    }
    return out
  }

  getView(tabId: string): WebContentsView | undefined {
    const tab = this.tabs.get(tabId)
    if (!tab || tab.view.webContents.isDestroyed()) return undefined
    return tab.view
  }

  detachForWatch(tabId: string): WebContentsView | undefined {
    const tab = this.tabs.get(tabId)
    if (!tab || tab.view.webContents.isDestroyed()) return undefined
    if (this.host && !this.host.isDestroyed() && this.host.contentView.children.includes(tab.view)) {
      this.host.contentView.removeChildView(tab.view)
    }
    this.watchedTabId = tabId
    return tab.view
  }

  returnFromWatch(tabId: string): void {
    if (this.watchedTabId === tabId) this.watchedTabId = null
    const tab = this.tabs.get(tabId)
    if (!tab || tab.view.webContents.isDestroyed()) return
    const host = this.ensureHost(tab.viewport.width, tab.viewport.height)
    if (!host.contentView.children.includes(tab.view)) {
      host.contentView.addChildView(tab.view)
    }
    tab.view.setBorderRadius(0)
    tab.view.setBounds({ x: 0, y: 0, width: tab.viewport.width, height: tab.viewport.height })
  }

  private async ensureSession(clientId: string): Promise<{ partition: string; ses: Session }> {
    const existing = this.clientSessions.get(clientId)
    if (existing) return existing
    // No "persist:" prefix: strictly ephemeral in-memory partition isolated per agent and from all user profiles.
    const partition = 'cooper-agent-' + randomBytes(8).toString('hex')
    const ses = session.fromPartition(partition)
    const created = { partition, ses }
    this.clientSessions.set(clientId, created)
    try {
      await this.privacy.session(ses)
    } catch {
      if (this.clientSessions.get(clientId) === created) this.clientSessions.delete(clientId)
      throw new AgentError('Could not apply Cooper’s network settings to this tab.')
    }
    // Stopped while waiting.
    if (this.clientSessions.get(clientId) !== created) throw abortError()
    // Set after the shared privacy hooks, which would otherwise ask the user.
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.on('will-download', (_event, item) => item.cancel())
    return created
  }

  private hostTargetSize(minW: number, minH: number): { width: number; height: number } {
    const work = screen.getPrimaryDisplay().workAreaSize
    const width = Math.min(Math.max(VIEWPORT_PRESETS.desktop.width, minW), Math.max(VIEWPORT_PRESETS.desktop.width, work.width))
    const height = Math.min(Math.max(VIEWPORT_PRESETS.desktop.height, minH), Math.max(VIEWPORT_PRESETS.desktop.height, work.height))
    return { width, height }
  }

  private ensureHost(minW = VIEWPORT_PRESETS.desktop.width, minH = VIEWPORT_PRESETS.desktop.height): BaseWindow {
    const target = this.hostTargetSize(minW, minH)
    if (this.host && !this.host.isDestroyed()) {
      const [curW, curH] = this.host.getContentSize()
      if (target.width > curW || target.height > curH) {
        this.host.setContentSize(Math.max(curW, target.width), Math.max(curH, target.height))
      }
      return this.host
    }
    const host = new BaseWindow({
      width: target.width,
      height: target.height,
      show: false,
      opacity: 0,
      focusable: false,
      skipTaskbar: true,
      frame: false,
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      hiddenInMissionControl: true
    })
    host.excludedFromShownWindowsMenu = true
    host.setIgnoreMouseEvents(true)
    host.showInactive()
    this.host = host
    return host
  }

  private cleanupHostIfIdle() {
    if (this.tabs.size > 0) return
    if (this.host && !this.host.isDestroyed()) this.host.destroy()
    this.host = null
  }

  /** The site a client's tab is on, for the activity list. */
  tabOrigin(tabId: string, clientId: string): string | undefined {
    const tab = this.tabs.get(tabId)
    if (!tab || tab.ownerId !== clientId || tab.view.webContents.isDestroyed()) return undefined
    return originOfHttpUrl(tab.view.webContents.getURL()) ?? undefined
  }

  private requireTab(tabId: string, clientId: string): AgentTab {
    const tab = this.tabs.get(tabId)
    if (!tab || tab.ownerId !== clientId || tab.view.webContents.isDestroyed()) {
      throw new AgentError(`Unknown agent tab "${tabId}".`)
    }
    return tab
  }

  private tabInfo(tab: AgentTab) {
    const wc = tab.view.webContents
    const allowedList = tab.authenticatedOrigins ? [...tab.authenticatedOrigins] : undefined
    return {
      tabId: tab.id,
      url: tab.authenticatedOrigins ? redactUrl(sanitizeAgentUrl(wc.getURL())) : sanitizeAgentUrl(wc.getURL()),
      title: wc.getTitle() || '',
      canGoBack: wc.navigationHistory.canGoBack(),
      viewport: { ...tab.viewport },
      ...(tab.authenticatedOrigin ? { authenticatedOrigin: tab.authenticatedOrigin } : {}),
      ...(allowedList && allowedList.length > 1 ? { authenticatedOrigins: allowedList } : {})
    }
  }

  private async runScript<T>(wc: WebContents, code: string, signal: AbortSignal): Promise<T> {
    if (signal.aborted) throw abortError()
    if (wc.isDestroyed()) throw new AgentError('Agent tab was closed.')
    await waitForLoad(wc, signal)
    if (wc.isDestroyed()) throw new AgentError('Agent tab was closed.')
    const result = await within(wc.executeJavaScriptInIsolatedWorld(AGENT_WORLD_ID, [{ code }]), signal, SCRIPT_TIMEOUT_MS, () => {
      throw new AgentError('The page is not responding.')
    })
    return unwrap<T>(result)
  }

  /** Frame scripts share the frame's own context, so callers must treat results as untrusted. */
  private async runInFrame<T>(frame: WebFrameMain, code: string, signal: AbortSignal, timeoutMs = SCRIPT_TIMEOUT_MS): Promise<T> {
    if (frame.isDestroyed()) throw new AgentError('Embedded frame is no longer available. Run browser.snapshot again.')
    const result = await within<unknown>(frame.executeJavaScript(code), signal, timeoutMs, () => {
      throw new AgentError('The embedded frame is not responding.')
    })
    return unwrap<T>(result)
  }

  /** Signed-in tabs expose only frames on approved sites. Others may hold the user's other accounts. */
  private canReadFrame(tab: AgentTab, frame: WebFrameMain): boolean {
    if (frame.isDestroyed() || !frame.parent) return false
    const origin = originOfHttpUrl(frame.origin)
    return tab.authenticatedOrigins ? allowsOrigin(tab.authenticatedOrigins, origin) : origin !== null
  }

  private readableFrames(tab: AgentTab): WebFrameMain[] {
    return tab.view.webContents.mainFrame.framesInSubtree.filter(frame => this.canReadFrame(tab, frame)).slice(0, MAX_FRAMES)
  }

  /** Splits `f2e4` into its frame and the ref inside it. */
  private resolveRef(tab: AgentTab, ref: string | undefined): { frame?: WebFrameMain; ref?: string } {
    const match = ref && /^f(\d+)(e\d+)$/.exec(ref)
    if (!match) return { ref }
    const frame = tab.frames[Number(match[1]) - 1]
    if (!frame || !this.canReadFrame(tab, frame)) throw new AgentError('Element ref not found or stale. Run browser.snapshot again.')
    return { frame, ref: match[2] }
  }

  /** Reports a frame's size, or converts a point inside it, by asking its parent page. */
  private async askParent<T>(tab: AgentTab, frame: WebFrameMain, signal: AbortSignal, point?: { x: number; y: number }): Promise<T> {
    const parent = frame.parent
    if (!parent) throw new AgentError('Embedded frame is no longer available. Run browser.snapshot again.')
    const { index } = await this.runInFrame<{ index: number }>(frame, FRAME_INDEX_SCRIPT, signal, FRAME_TIMEOUT_MS)
    if (!Number.isInteger(index) || index < 0) throw new AgentError('Embedded frame is no longer available.')
    const code = buildFramePointScript(index, point)
    return parent.parent
      ? this.runInFrame<T>(parent, code, signal, FRAME_TIMEOUT_MS)
      : this.runScript<T>(tab.view.webContents, code, signal)
  }

  /** Scrolls a target into view and returns where to point, in the tab's own coordinates. */
  private async prepareTarget(tab: AgentTab, rawRef: string | undefined, selector: string | undefined, allowDisabled: boolean, signal: AbortSignal) {
    const { frame, ref } = this.resolveRef(tab, rawRef)
    const code = buildPreparePointerScript(ref, selector, allowDisabled)
    // `inFrame` tells callers how to deliver input.
    if (!frame) {
      const target = await this.runScript<PointerTarget>(tab.view.webContents, code, signal)
      // Clicking the frame element itself would reach into a site the user never approved.
      if (tab.authenticatedOrigins && ['iframe', 'frame', 'object', 'embed'].includes(target.tag)) {
        throw new AgentError('Embedded frames in a signed-in tab can only be used through refs from browser.snapshot.')
      }
      return { ...target, inFrame: false }
    }
    const target = await this.runInFrame<PointerTarget>(frame, code, signal)
    let point = { x: Number(target.x), y: Number(target.y) }
    for (let inner = frame; inner.parent; inner = inner.parent) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new AgentError('Target position is unavailable.')
      point = await this.askParent<{ x: number; y: number }>(tab, inner, signal, point)
    }
    return { x: point.x, y: point.y, tag: String(target.tag), role: String(target.role), name: String(target.name).slice(0, 120), inFrame: true }
  }

  private async movePointer(wc: WebContents, target: { x: number; y: number; inFrame: boolean }, click: boolean, signal: AbortSignal): Promise<void> {
    const point = pointAt(wc, target)
    const press = { button: 'left' as const, clickCount: 1 }
    if (!target.inFrame) {
      wc.sendInputEvent({ type: 'mouseMove', ...point })
      if (!click) return
      wc.sendInputEvent({ type: 'mouseDown', ...point, ...press })
      wc.sendInputEvent({ type: 'mouseUp', ...point, ...press })
      return
    }
    await within(withDevTools(wc, async send => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
      if (!click) return
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, ...press })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, ...press })
    }), signal, SCRIPT_TIMEOUT_MS, () => { throw new AgentError('The embedded frame is not responding.') })
  }

  private async sendKey(tab: AgentTab, key: string, modifiers: KeyModifier[], signal: AbortSignal): Promise<void> {
    const wc = tab.view.webContents
    const typed = modifiers.some(m => m !== 'shift') ? '' : key === 'Enter' || key === 'Return' ? '\r' : key === 'Space' ? ' ' : key.length === 1 ? key : ''
    const focused = wc.focusedFrame
    if (focused && this.canReadFrame(tab, focused)) {
      const base = {
        key: key === 'Space' ? ' ' : key === 'Return' ? 'Enter' : key,
        windowsVirtualKeyCode: KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0),
        modifiers: modifiers.reduce((bits, m) => bits | MODIFIER_BITS[m], 0)
      }
      await within(withDevTools(wc, async send => {
        await send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...base, ...(typed ? { text: typed } : {}) })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
      }), signal, SCRIPT_TIMEOUT_MS, () => { throw new AgentError('The embedded frame is not responding.') })
      return
    }
    const keyCode = ELECTRON_KEY_MAP[key] ?? key
    const mods = modifiers.length ? { modifiers } : {}
    wc.sendInputEvent({ type: 'keyDown', keyCode, ...mods })
    if (typed) wc.sendInputEvent({ type: 'char', keyCode: typed, ...mods })
    wc.sendInputEvent({ type: 'keyUp', keyCode, ...mods })
  }

  private async snapshotFrames(tab: AgentTab, signal: AbortSignal) {
    const found = await Promise.all(this.readableFrames(tab).map(async frame => {
      try {
        const size = await this.askParent<{ width: number; height: number }>(tab, frame, signal)
        if (size.width < 20 || size.height < 20) return null
        const data = await this.runInFrame<PageSnapshot>(frame, buildSnapshotScript(), signal, FRAME_TIMEOUT_MS)
        return { frame, data }
      } catch (error) {
        if (signal.aborted) throw error
        return null // Hidden, busy or gone.
      }
    }))
    const visible = found.filter(item => item !== null)
    tab.frames = visible.map(item => item.frame)
    return visible.map(({ frame, data }, i) => ({
      frame: `f${i + 1}`,
      url: frame.isDestroyed() ? '' : sanitizeAgentUrl(frame.url) || frame.origin,
      elements: (Array.isArray(data?.elements) ? data.elements : []).slice(0, MAX_FRAME_ELEMENTS)
        .map(el => ({ ...(el as object), ref: `f${i + 1}${String((el as { ref?: unknown } | null)?.ref)}` })),
      text: String(data?.text ?? '').slice(0, MAX_FRAME_TEXT)
    }))
  }

  /** Loads a URL without letting one slow resource hold up the agent. */
  private async loadPage(tab: AgentTab, url: string, signal: AbortSignal): Promise<void> {
    const wc = tab.view.webContents
    tab.blockedRedirectOrigin = null
    let ready = false
    const onReady = () => { ready = true }
    wc.once('dom-ready', onReady)
    const requireAllowed = () => {
      if (tab.blockedRedirectOrigin && tab.authenticatedOrigins) {
        throw new AgentError(`Authenticated tab blocked redirect to ${tab.blockedRedirectOrigin}; locked to ${[...tab.authenticatedOrigins].join(', ')}.`)
      }
    }
    try {
      await within(wc.loadURL(url), signal, LOAD_TIMEOUT_MS, () => {
        if (!wc.isDestroyed()) wc.stop()
        if (!ready) throw new AgentError('The page took too long to respond.')
      }).catch(err => {
        if (err instanceof AgentError) throw err
        if (wc.isDestroyed()) throw new AgentError('Agent tab was closed.')
        requireAllowed()
        if (err && typeof err === 'object' && 'code' in err && err.code === 'ERR_ABORTED') return
        // A failed HTTPS upgrade is already reloading over HTTP.
        if (wc.isLoadingMainFrame()) return
        throw new AgentError(`Could not load URL (${err instanceof Error ? err.message : 'navigation failed'}).`)
      })
      requireAllowed()
      if (wc.isDestroyed()) throw new AgentError('Agent tab was closed.')
      await waitForLoad(wc, signal)
      requireAllowed()
    } catch (error) {
      if (!wc.isDestroyed()) wc.stop()
      throw error
    } finally {
      if (!wc.isDestroyed()) wc.removeListener('dom-ready', onReady)
    }
  }

  countTabsForClient(clientId: string): number {
    let n = 0
    for (const tab of this.tabs.values()) {
      if (tab.ownerId === clientId && !tab.view.webContents.isDestroyed()) n++
    }
    return n
  }

  async inspectReadOnlyWebContents(wc: WebContents, signal: AbortSignal) {
    if (signal.aborted) throw abortError()
    if (wc.isDestroyed()) throw new AgentError('Active tab is no longer available.')
    const url = pageAddress(wc.getURL())
    if (!url) throw new AgentError('Active tab is not an http:// or https:// page.')
    const data = await this.runScript<PageSnapshot>(wc, buildSnapshotScript(true), signal)
    return {
      url,
      title: wc.getTitle() || '',
      readOnly: true,
      ...redactPage(data, true),
      untrusted: true
    }
  }

  async execute(
    signal: AbortSignal,
    op: BrowserRequest,
    client: AgentClient,
    authContext?: AuthenticatedTabContext
  ): Promise<unknown> {
    if (signal.aborted) throw abortError()
    switch (op.command) {
      case 'browser.list':
        return {
          tabs: [...this.tabs.values()]
            .filter(t => t.ownerId === client.id && !t.view.webContents.isDestroyed())
            .map(t => ({ ...this.tabInfo(t), loading: t.loading }))
        }
      case 'browser.open':
        return this.openTab(op.url, client, signal, op.authenticated ? authContext : undefined)
      case 'browser.navigate':
        return this.navigateTab(op.tabId, op.url, client.id, signal)
      case 'browser.snapshot':
        return this.snapshotTab(op.tabId, client.id, signal)
      case 'browser.query':
        return this.queryTab(
          op.tabId,
          op.selector,
          { styles: op.styles, attributes: op.attributes, includeText: op.includeText, limit: op.limit },
          client.id,
          signal
        )
      case 'browser.inspect_active':
        throw new AgentError('Use the active-tab inspection path.')
      case 'browser.screenshot':
        return this.screenshotTab(
          op.tabId,
          client.id,
          op.format ?? 'png',
          op.quality ?? 80,
          { ref: op.ref, selector: op.selector, annotate: op.annotate },
          signal
        )
      case 'browser.console':
        return this.readConsole(op.tabId, client.id, op.level, op.limit ?? 50, op.clear ?? false)
      case 'browser.network':
        return this.readNetwork(op.tabId, client.id, op.status ?? 'all', op.resourceType, op.limit ?? 50, op.clear ?? false)
      case 'browser.viewport':
        return this.setViewport(op.tabId, client.id, resolveViewport(op), signal)
      case 'browser.click':
        return this.clickInTab(op.tabId, op.ref, op.selector, client.id, signal)
      case 'browser.hover':
        return this.hoverInTab(op.tabId, op.ref, op.selector, client.id, signal)
      case 'browser.press_key':
        return this.pressKeyInTab(op.tabId, op.key, op.modifiers ?? [], client.id, signal)
      case 'browser.fill':
        return this.fillInTab(op.tabId, op.value, op.ref, op.selector, op.submit ?? false, client.id, signal)
      case 'browser.scroll':
        return this.scrollTab(op.tabId, op.direction, op.amount, op.ref, client.id, signal)
      case 'browser.wait':
        return this.waitInTab(op.tabId, op.selector, op.text, op.timeoutMs ?? 5000, client.id, signal)
      case 'browser.back':
        return this.backTab(op.tabId, client.id, signal)
      case 'browser.close':
        return this.closeTab(op.tabId, client.id)
    }
  }

  private async openTab(
    url: string,
    client: AgentClient,
    signal: AbortSignal,
    authContext?: AuthenticatedTabContext
  ) {
    if (!isAllowedAgentUrl(url)) throw new AgentError('Only http:// and https:// URLs are allowed.')
    const allowedOriginSet = authContext
      ? new Set([authContext.origin, ...(authContext.allowedOrigins ?? [])])
      : null
    const initialOrigin = originOfHttpUrl(url)
    if (allowedOriginSet && (!initialOrigin || !allowedOriginSet.has(initialOrigin))) {
      throw new AgentError(`Authenticated tab is locked to ${[...allowedOriginSet].join(', ')}.`)
    }
    const partition = authContext ? null : (await this.ensureSession(client.id)).partition
    if (signal.aborted) throw abortError()
    if (this.tabs.size >= MAX_TABS) {
      throw new AgentError(`Maximum of ${MAX_TABS} open agent tabs reached. Close an existing tab first.`)
    }
    const host = this.ensureHost()
    const id = 'tab_' + randomBytes(6).toString('hex')
    const viewport = { ...VIEWPORT_PRESETS.desktop }
    const webPreferences: Electron.WebPreferences = authContext
      ? {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          backgroundThrottling: false,
          session: authContext.session
        }
      : {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          backgroundThrottling: false,
          partition: partition!
        }
    const view = new WebContentsView({ webPreferences })
    view.setBackgroundColor('#ffffff')
    const wc = view.webContents
    const wcId = wc.id
    const defaultUserAgent = wc.getUserAgent()
    wc.setAudioMuted(true)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    const tab: AgentTab = {
      id,
      ownerId: client.id,
      ownerName: client.name,
      authenticatedOrigin: authContext?.origin ?? null,
      authenticatedOrigins: allowedOriginSet,
      blockedRedirectOrigin: null,
      viewport,
      defaultUserAgent,
      consoleLogs: [],
      networkLogs: [],
      view,
      loading: true,
      frames: []
    }
    const allowNav = (nextUrl: string) => {
      if (!isAllowedAgentUrl(nextUrl)) return false
      if (allowedOriginSet) {
        const nextOrigin = originOfHttpUrl(nextUrl)
        if (!allowsOrigin(allowedOriginSet, nextOrigin)) {
          tab.blockedRedirectOrigin = nextOrigin ?? nextUrl.slice(0, 80)
          return false
        }
      }
      return true
    }
    wc.on('will-navigate', (e, nextUrl) => {
      if (!allowNav(nextUrl)) e.preventDefault()
    })
    // Only the page itself is locked. Embedded frames redirect across sites all the time,
    // and agent scripts never read them.
    wc.on('will-redirect', details => {
      if (details.isMainFrame && !allowNav(details.url)) details.preventDefault()
    })
    wc.on('will-prevent-unload', e => e.preventDefault())
    wc.on('login', e => e.preventDefault())
    wc.on('select-client-certificate', e => e.preventDefault())

    this.tabs.set(id, tab)
    this.webContentsToTab.set(wcId, tab)
    this.privacy.page(wc)
    host.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: viewport.width, height: viewport.height })

    wc.on('console-message', details => {
      pushRing(tab.consoleLogs, formatConsoleEntry(details.level, details.message, details.sourceId, details.lineNumber))
    })

    const notify = () => this.onChange()
    wc.on('did-start-loading', () => { tab.loading = true; notify() })
    wc.on('did-stop-loading', () => { tab.loading = false; notify() })
    wc.on('page-title-updated', notify)
    wc.on('did-navigate', notify)
    wc.on('did-navigate-in-page', notify)
    wc.once('destroyed', () => {
      this.webContentsToTab.delete(wcId)
      const existed = this.tabs.delete(id)
      if (this.watchedTabId === id) this.watchedTabId = null
      if (existed) {
        this.cleanupHostIfIdle()
        this.onTabClosed?.(id, view)
        notify()
      }
    })
    notify()

    try {
      await this.loadPage(tab, url, signal)
      return this.tabInfo(tab)
    } catch (error) {
      this.destroyTab(id)
      throw error
    }
  }

  private async navigateTab(tabId: string, url: string, clientId: string, signal: AbortSignal) {
    if (!isAllowedAgentUrl(url)) throw new AgentError('Only http:// and https:// URLs are allowed.')
    const tab = this.requireTab(tabId, clientId)
    const nextOrigin = originOfHttpUrl(url)
    if (tab.authenticatedOrigins && !allowsOrigin(tab.authenticatedOrigins, nextOrigin)) {
      throw new AgentError(`Authenticated tab is locked to ${[...tab.authenticatedOrigins].join(', ')}.`)
    }
    await this.loadPage(tab, url, signal)
    return this.tabInfo(tab)
  }

  private readConsole(tabId: string, clientId: string, level: ConsoleLevel | undefined, limit: number, clear: boolean) {
    const tab = this.requireTab(tabId, clientId)
    const filtered = level ? tab.consoleLogs.filter(e => e.level === level) : tab.consoleLogs
    const entries = filtered.slice(-limit)
    const total = filtered.length
    if (clear) tab.consoleLogs = []
    return { tabId, total, entries, untrusted: true }
  }

  private readNetwork(
    tabId: string,
    clientId: string,
    status: 'all' | 'error',
    resourceType: string | undefined,
    limit: number,
    clear: boolean
  ) {
    const tab = this.requireTab(tabId, clientId)
    let filtered = tab.networkLogs
    if (status === 'error') {
      filtered = filtered.filter(e => Boolean(e.error) || e.statusCode >= 400 || e.statusCode === 0)
    }
    if (resourceType) {
      const target = resourceType.toLowerCase()
      filtered = filtered.filter(e => e.resourceType.toLowerCase() === target)
    }
    const entries = filtered.slice(-limit)
    const total = filtered.length
    if (clear) tab.networkLogs = []
    return { tabId, total, entries, untrusted: true }
  }

  private async setViewport(tabId: string, clientId: string, spec: ViewportSpec, signal: AbortSignal) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    tab.viewport = { ...spec }
    wc.setUserAgent(spec.mobile ? MOBILE_USER_AGENT : tab.defaultUserAgent)
    if (this.watchedTabId !== tabId) {
      this.ensureHost(spec.width, spec.height)
      tab.view.setBounds({ x: 0, y: 0, width: spec.width, height: spec.height })
    }
    await waitMs(220, signal)
    return this.tabInfo(tab)
  }

  private async snapshotTab(tabId: string, clientId: string, signal: AbortSignal) {
    const tab = this.requireTab(tabId, clientId)
    const data = await this.runScript<PageSnapshot>(tab.view.webContents, buildSnapshotScript(), signal)
    const frames = await this.snapshotFrames(tab, signal)
    return {
      ...this.tabInfo(tab),
      ...redactPage({ ...data, ...(frames.length ? { frames } : {}) }, !!tab.authenticatedOrigins),
      untrusted: true
    }
  }

  private async queryTab(
    tabId: string,
    selector: string,
    opts: { styles?: string[]; attributes?: string[]; includeText?: boolean; limit?: number },
    clientId: string,
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    const data = await this.runScript<{ total: number; elements: unknown[] }>(
      tab.view.webContents,
      buildQueryScript(selector, opts),
      signal
    )
    return {
      ...this.tabInfo(tab),
      selector,
      ...redactPage(data, !!tab.authenticatedOrigins),
      untrusted: true
    }
  }

  private async screenshotTab(
    tabId: string,
    clientId: string,
    format: 'png' | 'jpeg',
    quality: number,
    opts: { ref?: string; selector?: string; annotate?: boolean },
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    if (signal.aborted) throw abortError()
    const wc = tab.view.webContents
    let clip: Electron.Rectangle | undefined
    if (this.resolveRef(tab, opts.ref).frame) throw new AgentError('Screenshots can crop only to elements on the main page.')
    if (opts.ref || opts.selector) {
      clip = await this.runScript<Electron.Rectangle>(
        wc,
        buildMeasureTargetScript(opts.ref, opts.selector),
        signal
      )
      // Page scripts measure in CSS pixels. Capture and input work in window pixels.
      const zoom = wc.getZoomFactor()
      clip = {
        x: Math.floor(clip.x * zoom), y: Math.floor(clip.y * zoom),
        width: Math.ceil(clip.width * zoom), height: Math.ceil(clip.height * zoom)
      }
      await waitMs(30, signal)
    }
    let annotated = false
    let annotationCount = 0
    if (opts.annotate) {
      const overlay = await this.runScript<{ count: number }>(wc, buildAnnotateOverlayScript(true), signal)
      annotated = true
      annotationCount = overlay.count
      await waitMs(40, signal)
    }
    let img: Electron.NativeImage | null = null
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          img = clip ? await wc.capturePage(clip) : await wc.capturePage()
          if (!img.isEmpty()) break
        } catch {
          img = null
        }
        if (attempt < 3 && !signal.aborted && !wc.isDestroyed()) {
          // A page loaded behind another window has never been drawn, and waiting won't change that.
          await within(
            withDevTools(wc, async send => { await send('Page.captureScreenshot', { format: 'jpeg', quality: 1 }) }).catch(() => {}),
            signal, SCRIPT_TIMEOUT_MS, () => {})
          if (attempt) await waitMs(250, signal)
        }
      }
    } finally {
      if (annotated && !wc.isDestroyed()) {
        await wc.executeJavaScriptInIsolatedWorld(AGENT_WORLD_ID, [{ code: buildAnnotateOverlayScript(false) }]).catch(() => {})
      }
    }
    if (signal.aborted) throw abortError()
    if (!img || img.isEmpty()) throw new AgentError('Could not capture screenshot for this tab.')
    const size = img.getSize()
    if (size.width > SCREENSHOT_MAX_WIDTH) {
      img = img.resize({ width: SCREENSHOT_MAX_WIDTH, quality: 'good' })
    }
    const finalSize = img.getSize()
    const isJpeg = format === 'jpeg'
    const buf = isJpeg ? img.toJPEG(quality) : img.toPNG()
    return {
      ...this.tabInfo(tab),
      mimeType: isJpeg ? 'image/jpeg' : 'image/png',
      width: finalSize.width,
      height: finalSize.height,
      ...(clip ? { clipped: true } : {}),
      ...(annotated ? { annotated: true, annotationCount } : {}),
      dataBase64: buf.toString('base64')
    }
  }

  private async hoverInTab(tabId: string, ref: string | undefined, selector: string | undefined, clientId: string, signal: AbortSignal) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    const target = await this.prepareTarget(tab, ref, selector, true, signal)
    await this.movePointer(wc, target, false, signal)
    await waitMs(60, signal)
    return {
      ...this.tabInfo(tab),
      hovered: { tag: target.tag, role: target.role, name: target.name }
    }
  }

  private async pressKeyInTab(
    tabId: string,
    key: string,
    modifiers: KeyModifier[],
    clientId: string,
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    await this.sendKey(tab, key, modifiers, signal)
    await settleAfterInteraction(wc, signal)
    return {
      ...this.tabInfo(tab),
      pressed: key
    }
  }

  private async clickInTab(tabId: string, ref: string | undefined, selector: string | undefined, clientId: string, signal: AbortSignal) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    const target = await this.prepareTarget(tab, ref, selector, false, signal)
    await this.movePointer(wc, target, true, signal)
    await settleAfterInteraction(wc, signal)
    return {
      ...this.tabInfo(tab),
      clicked: { tag: target.tag, role: target.role, name: target.name }
    }
  }

  private async fillInTab(
    tabId: string,
    value: string,
    ref: string | undefined,
    selector: string | undefined,
    submit: boolean,
    clientId: string,
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    const target = this.resolveRef(tab, ref)
    const code = buildFillScript(value, target.ref, selector)
    const filled = target.frame
      ? await this.runInFrame<{ tag: string; role: string; name: string }>(target.frame, code, signal)
      : await this.runScript<{ tag: string; role: string; name: string }>(wc, code, signal)
    if (submit) {
      await this.sendKey(tab, 'Enter', [], signal)
      await settleAfterInteraction(wc, signal)
    }
    return {
      ...this.tabInfo(tab),
      filled
    }
  }

  private async scrollTab(
    tabId: string,
    direction: 'up' | 'down' | 'top' | 'bottom' | undefined,
    amount: number | undefined,
    ref: string | undefined,
    clientId: string,
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    const target = this.resolveRef(tab, ref)
    const code = buildScrollScript(direction, amount ?? 500, target.ref)
    type Scrolled = { scrollX: number; scrollY: number; scrollHeight: number; viewportHeight: number }
    const result = target.frame
      ? await this.runInFrame<Scrolled>(target.frame, code, signal)
      : await this.runScript<Scrolled>(tab.view.webContents, code, signal)
    return { tabId, ...result }
  }

  private async waitInTab(
    tabId: string,
    selector: string | undefined,
    text: string | undefined,
    timeoutMs: number,
    clientId: string,
    signal: AbortSignal
  ) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    if (!selector && !text) {
      if (wc.isLoadingMainFrame()) await waitForLoad(wc, signal, timeoutMs, false)
      else await waitMs(timeoutMs, signal)
      return { ...this.tabInfo(tab), matched: true }
    }
    const deadline = Date.now() + timeoutMs
    const script = buildWaitProbeScript(selector, text)
    while (true) {
      const probe = await this.runScript<{ matched: boolean }>(wc, script, signal)
      if (probe.matched) return { ...this.tabInfo(tab), matched: true }
      const inFrames = await Promise.all(this.readableFrames(tab).map(frame =>
        this.runInFrame<{ matched: boolean }>(frame, script, signal, FRAME_TIMEOUT_MS).then(result => result?.matched === true, () => false)))
      if (signal.aborted) throw abortError()
      if (inFrames.includes(true)) return { ...this.tabInfo(tab), matched: true }
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new AgentError(selector ? `Timed out waiting for selector "${selector}".` : 'Timed out waiting for text.')
      }
      await waitMs(Math.min(100, remaining), signal)
    }
  }

  private async backTab(tabId: string, clientId: string, signal: AbortSignal) {
    const tab = this.requireTab(tabId, clientId)
    const wc = tab.view.webContents
    if (!wc.navigationHistory.canGoBack()) {
      return { ...this.tabInfo(tab), navigated: false }
    }
    wc.navigationHistory.goBack()
    await settleAfterInteraction(wc, signal)
    return { ...this.tabInfo(tab), navigated: true }
  }

  private destroyTab(tabId: string): boolean {
    const tab = this.tabs.get(tabId)
    if (!tab) return false
    this.tabs.delete(tabId)
    if (!tab.view.webContents.isDestroyed()) {
      this.webContentsToTab.delete(tab.view.webContents.id)
    }
    if (this.watchedTabId === tabId) this.watchedTabId = null
    this.onTabClosed?.(tabId, tab.view)
    if (this.host && !this.host.isDestroyed() && this.host.contentView.children.includes(tab.view)) {
      this.host.contentView.removeChildView(tab.view)
    }
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    this.cleanupHostIfIdle()
    this.onChange()
    return true
  }

  private closeTab(tabId: string, clientId: string) {
    this.requireTab(tabId, clientId)
    this.destroyTab(tabId)
    return { tabId, closed: true }
  }

  closeClient(clientId: string): void {
    const ids = [...this.tabs.values()].filter(t => t.ownerId === clientId).map(t => t.id)
    for (const id of ids) this.destroyTab(id)
    const entry = this.clientSessions.get(clientId)
    this.clientSessions.delete(clientId)
    if (entry) {
      void entry.ses.clearStorageData().catch(() => {})
      void entry.ses.clearCache().catch(() => {})
    }
  }

  closeAll(): void {
    const ids = [...this.tabs.keys()]
    for (const id of ids) this.destroyTab(id)
    if (this.host && !this.host.isDestroyed()) this.host.destroy()
    this.host = null
    const sessions = [...this.clientSessions.values()]
    this.clientSessions.clear()
    for (const { ses } of sessions) {
      void ses.clearStorageData().catch(() => {})
      void ses.clearCache().catch(() => {})
    }
  }
}
