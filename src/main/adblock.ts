import { ElectronBlocker, Request, fromElectronDetails } from '@ghostery/adblocker-electron'
import { ipcMain, net, type IpcMainInvokeEvent, type OnBeforeRequestListenerDetails, type OnHeadersReceivedListenerDetails, type Session } from 'electron'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import createFilterWorker from './filter-worker?nodeWorker'
import type { FilterWorkerInput, FilterWorkerResult } from './filter-worker'
import { fetchFilterPayload } from './filter-fetch'
import { countCustomFilterRules, hostMatchesAllowlist } from './privacy-rules'
import { FilterUpdates, type FilterBuild } from './filter-updates'
import { YouTubeSafeBlocker, blockerAllowsGenericHides, bundleInjectedScripts } from './youtube-blocker'

const CHANNELS = {
  inject: '@ghostery/adblocker/inject-cosmetic-filters',
  mutation: '@ghostery/adblocker/is-mutation-observer-enabled'
} as const

interface CosmeticUpdateMsg {
  classes?: string[]
  hrefs?: string[]
  ids?: string[]
  lifecycle?: 'start' | 'dom-update'
}

function sanitizeCosmeticMsg(raw: unknown): CosmeticUpdateMsg | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const m = raw as Record<string, unknown>
  const strArr = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 4096) : undefined
  const lifecycle = m.lifecycle === 'start' || m.lifecycle === 'dom-update' ? m.lifecycle : undefined
  return {
    classes: strArr(m.classes),
    hrefs: strArr(m.hrefs),
    ids: strArr(m.ids),
    lifecycle
  }
}

function resolvePreloadPath(): string | null {
  const cooperPreload = join(__dirname, '../preload/adblock-cosmetics.js')
  if (existsSync(cooperPreload)) return cooperPreload
  try {
    return createRequire(import.meta.url).resolve('@ghostery/adblocker-electron-preload')
  } catch (err) {
    console.error('[adblock] could not resolve cosmetic preload script', err)
    return null
  }
}

function hostOf(url: string | undefined): string {
  if (!url) return ''
  let start = 0
  if (url.startsWith('https://')) start = 8
  else if (url.startsWith('http://')) start = 7
  else {
    try {
      return new URL(url).hostname.toLowerCase()
    } catch {
      return ''
    }
  }
  let end = url.length
  for (let i = start; i < url.length; i++) {
    const c = url.charCodeAt(i)
    if (c === 47 || c === 63 || c === 35) {
      end = i
      break
    }
    if (c === 64 || c === 91 || c > 126) {
      try {
        return new URL(url).hostname.toLowerCase()
      } catch {
        return ''
      }
    }
  }
  const auth = url.slice(start, end)
  const colon = auth.indexOf(':')
  return (colon >= 0 ? auth.slice(0, colon) : auth).toLowerCase()
}

export interface AdBlockOptions {
  enabled: boolean
  allowlist: string[]
  customFiltersEnabled: boolean
  customFilters: string
}

export interface AdBlockMatchResult {
  cancel?: boolean
  redirectURL?: string
  blocked: boolean
}

/**
 * Built-in ad and tracker blocking (Ghostery's engine with prebuilt ads + tracking
 * lists, cached on disk) plus optional per-site allowlist and custom uBO/ABP rules.
 *
 * Network hooks are invoked by PrivacyManager so multiple webRequest features never
 * overwrite each other on an Electron session.
 */
export class AdBlock {
  private blocker: ElectronBlocker | null = null
  readonly updates: FilterUpdates
  private customBlocker: ElectronBlocker | null = null
  private customFiltersSource = ''
  private customFiltersParsed = false
  private preloadPath = resolvePreloadPath()
  private sessions = new Set<Session>()
  private preloadIds = new Map<Session, string>()
  private ipcRegistered = false
  private isIgnoredWc: ((wcId: number) => boolean) | null = null

  private enabled = false
  private allowlist: string[] = []
  private customFiltersEnabled = false
  private customFilterCount = 0

  constructor(cachePath: string) {
    this.updates = new FilterUpdates(cachePath, buildFilters, engine => {
      this.blocker = engine
      this.syncPreloads()
    })
  }

  setIgnoreCheck(fn: (wcId: number) => boolean): void {
    this.isIgnoredWc = fn
  }

  init(opts: AdBlockOptions): void {
    this.registerCosmeticIpc()
    this.configure(opts)
  }

  /** Registers a session so cosmetic preloads stay synced with adblock state. */
  add(session: Session): void {
    if (this.sessions.has(session)) return
    this.sessions.add(session)
    this.syncSessionPreload(session)
  }

  /** Updates enabled flag, allowlist, and optional custom filter rules live. */
  configure(opts: AdBlockOptions): void {
    this.enabled = opts.enabled
    this.allowlist = opts.allowlist
      .map((raw) => raw.trim().toLowerCase().replace(/^\.+|\.+$/g, ''))
      .filter(Boolean)
    this.customFiltersEnabled = opts.customFiltersEnabled
    if (opts.customFilters !== this.customFiltersSource) {
      this.customFiltersSource = opts.customFilters
      this.customFilterCount = countCustomFilterRules(opts.customFilters)
      this.customFiltersParsed = false
      if (this.customFilterCount === 0) {
        this.customBlocker = null
        this.customFiltersParsed = true
      }
    }
    if (this.enabled && this.customFiltersEnabled && !this.customFiltersParsed) {
      this.customFiltersParsed = true
      if (this.customFilterCount > 0) {
        try {
          this.customBlocker = YouTubeSafeBlocker.parse(this.customFiltersSource, {
            enableCompression: false
          })
        } catch (err) {
          console.error('[adblock] could not parse custom filters', err)
          this.customBlocker = null
        }
      } else {
        this.customBlocker = null
      }
    }
    this.updates.setEnabled(this.enabled)
    this.syncPreloads()
  }

  getCustomFilterCount(): number {
    return this.customFiltersEnabled ? this.customFilterCount : 0
  }

  isAllowlisted(url: string | undefined): boolean {
    if (this.allowlist.length === 0) return false
    const host = hostOf(url)
    return !!host && hostMatchesAllowlist(host, this.allowlist)
  }

  /** Evaluates a sub-resource request against custom + prebuilt filter lists. */
  matchRequest(details: OnBeforeRequestListenerDetails, pageUrl: string): AdBlockMatchResult {
    if (!this.enabled || (!this.blocker && !(this.customFiltersEnabled && this.customBlocker))) {
      return { blocked: false }
    }
    const effectivePageUrl = pageUrl || details.referrer || ''
    if (this.isAllowlisted(effectivePageUrl)) return { blocked: false }

    const request = fromElectronDetails({
      ...details,
      referrer: effectivePageUrl || details.referrer
    })
    if (request.type === 'other') request.guessTypeOfRequest()
    if (request.isMainFrame()) return { blocked: false }

    // Custom rules run first so user exceptions (@@||...) override built-in blocks.
    if (this.customFiltersEnabled && this.customBlocker) {
      const customRes = this.customBlocker.match(request)
      if (customRes.exception) return { blocked: false }
      if (customRes.redirect) return { redirectURL: customRes.redirect.dataUrl, blocked: true }
      if (customRes.match) return { cancel: true, blocked: true }
    }

    if (this.blocker) {
      const res = this.blocker.match(request)
      if (res.redirect) return { redirectURL: res.redirect.dataUrl, blocked: true }
      if (res.match) return { cancel: true, blocked: true }
    }

    return { blocked: false }
  }

  /** Returns CSP directives to inject on main/sub frames, if any. */
  getCspDirectives(details: OnHeadersReceivedListenerDetails, pageUrl: string): string | undefined {
    if (!this.enabled || (!this.blocker && !(this.customFiltersEnabled && this.customBlocker))) return undefined
    if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') return undefined
    const effectivePageUrl = pageUrl || details.url
    if (this.isAllowlisted(effectivePageUrl)) return undefined

    const req = fromElectronDetails(details)
    const parts: string[] = []
    const base = this.blocker?.getCSPDirectives(req)
    if (base) parts.push(base)
    const custom = this.customFiltersEnabled ? this.customBlocker?.getCSPDirectives(req) : undefined
    if (custom) parts.push(custom)
    return parts.length > 0 ? parts.join(';') : undefined
  }

  private shouldEnableDomMonitor(url: string): boolean {
    if (this.blocker && blockerAllowsGenericHides(this.blocker, url)) return true
    if (this.customFiltersEnabled && this.customBlocker && blockerAllowsGenericHides(this.customBlocker, url)) {
      return true
    }
    return false
  }

  private injectCosmetics(event: IpcMainInvokeEvent, url: string, msg?: CosmeticUpdateMsg): boolean {
    const isFirstRun = msg === undefined
    if (!isFirstRun && !this.shouldEnableDomMonitor(url)) return false

    const parsed = Request.fromRawDetails({ url, type: 'main_frame' })
    const hostname = parsed.hostname || ''
    const domain = parsed.domain || ''
    const query = {
      domain,
      hostname,
      url,
      classes: msg?.classes,
      hrefs: msg?.hrefs,
      ids: msg?.ids,
      getBaseRules: isFirstRun,
      getInjectionRules: isFirstRun,
      getExtendedRules: false,
      getRulesFromHostname: isFirstRun,
      getRulesFromDOM: !isFirstRun,
      callerContext: {
        frameId: event.frameId,
        processId: event.processId,
        lifecycle: msg?.lifecycle
      }
    }

    const styles: string[] = []
    const scripts: string[] = []
    const collect = (blocker: ElectronBlocker | null) => {
      if (!blocker) return
      const res = blocker.getCosmeticsFilters(query)
      if (!res.active) return
      if (res.styles.length > 0) styles.push(res.styles)
      if (res.scripts.length > 0) scripts.push(...res.scripts)
    }

    collect(this.blocker)
    if (this.customFiltersEnabled) collect(this.customBlocker)

    if (styles.length > 0 && !event.sender.isDestroyed()) {
      void event.sender.insertCSS(styles.join('\n'), { cssOrigin: 'user' }).catch(() => {})
    }
    // WebContents queues execution until loading finishes. A redirect (e.g.
    // YouTube's theme refresh) can then install both documents' JSON hooks
    // in the new page. Target only the document that requested the filters.
    const frame = event.senderFrame
    if (scripts.length > 0 && frame && !frame.detached) {
      const bundled = bundleInjectedScripts(scripts)
      if (bundled) {
        // Never pass userGesture: true; cosmetic scriptlets must not grant pages synthetic user activation.
        void frame.executeJavaScript(bundled, false).catch((err) => {
          console.error('[adblock] cosmetic scriptlet batch failed', err)
        })
      }
    }
    return isFirstRun ? this.shouldEnableDomMonitor(url) : false
  }

  private registerCosmeticIpc(): void {
    if (this.ipcRegistered) return
    this.ipcRegistered = true
    ipcMain.removeHandler(CHANNELS.mutation)
    ipcMain.removeHandler(CHANNELS.inject)

    ipcMain.handle(CHANNELS.mutation, async (event) => {
      if (!this.enabled || event.sender.isDestroyed()) return false
      if (this.isIgnoredWc?.(event.sender.id)) return false
      const frame = event.senderFrame
      if (!frame || frame.detached) return false
      const senderUrl = event.sender.getURL()
      const frameUrl = frame.url
      if (
        (!senderUrl.startsWith('http://') && !senderUrl.startsWith('https://')) ||
        (!frameUrl.startsWith('http://') && !frameUrl.startsWith('https://'))
      ) {
        return false
      }
      if (this.isAllowlisted(senderUrl) || this.isAllowlisted(frameUrl)) return false
      return this.shouldEnableDomMonitor(frameUrl)
    })

    ipcMain.handle(CHANNELS.inject, async (event, _url: unknown, msg?: unknown) => {
      if (!this.enabled || event.sender.isDestroyed()) return false
      if (this.isIgnoredWc?.(event.sender.id)) return false
      const frame = event.senderFrame
      if (!frame || frame.detached) return false
      const senderUrl = event.sender.getURL()
      const frameUrl = frame.url
      if (
        (!senderUrl.startsWith('http://') && !senderUrl.startsWith('https://')) ||
        (!frameUrl.startsWith('http://') && !frameUrl.startsWith('https://'))
      ) {
        return false
      }
      if (this.isAllowlisted(senderUrl) || this.isAllowlisted(frameUrl)) return false
      return this.injectCosmetics(event, frameUrl, sanitizeCosmeticMsg(msg))
    })
  }

  private syncPreloads(): void {
    for (const ses of this.sessions) this.syncSessionPreload(ses)
  }

  private syncSessionPreload(session: Session): void {
    const existingId = this.preloadIds.get(session)
    const want = this.enabled && this.preloadPath !== null && (this.blocker !== null || (this.customFiltersEnabled && this.customBlocker !== null))
    if (want && !existingId && this.preloadPath) {
      try {
        const id = session.registerPreloadScript({ type: 'frame', filePath: this.preloadPath })
        this.preloadIds.set(session, id)
      } catch (err) {
        console.error('[adblock] registerPreloadScript failed', err)
      }
    } else if (!want && existingId) {
      try {
        session.unregisterPreloadScript(existingId)
      } catch {
        // Session may already be torn down.
      }
      this.preloadIds.delete(session)
    }
  }
}

function runFilterWorker(input: FilterWorkerInput, signal: AbortSignal): Promise<FilterWorkerResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'))
      return
    }
    const worker = createFilterWorker({ workerData: input })
    let settled = false
    const cleanup = () => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', onAbort)
    }
    const terminate = () => {
      void worker.terminate()
    }
    const onAbort = () => {
      if (!settled) {
        settled = true
        cleanup()
        reject(new Error('Aborted'))
      }
      terminate()
    }
    const timeout = setTimeout(onAbort, 90_000)
    signal.addEventListener('abort', onAbort, { once: true })
    worker.once('message', (result: FilterWorkerResult) => {
      if (!settled) {
        settled = true
        cleanup()
        resolve(result)
      }
      terminate()
    })
    worker.once('error', (err) => {
      if (!settled) {
        settled = true
        cleanup()
        reject(err)
      }
      terminate()
    })
    worker.once('exit', () => {
      if (!settled) {
        settled = true
        cleanup()
        reject(new Error('Filter worker exited before completing'))
      }
    })
  })
}

async function buildFilters(basePath: string, full: boolean, signal: AbortSignal): Promise<FilterBuild> {
  const proxyFetch = (url: string, init?: RequestInit) => net.fetch(url, init)
  const hasBase = !full && existsSync(basePath)
  const payload = await fetchFilterPayload(proxyFetch, { full, hasBase, signal })
  signal.throwIfAborted()
  const first = await runFilterWorker({ basePath, full: full || !hasBase, ...payload }, signal)
  if (!('needsFull' in first)) return first
  // Base file on disk was missing or incompatible; download full lists + verified resources via net.fetch.
  const fullPayload = await fetchFilterPayload(proxyFetch, { full: true, hasBase: false, signal })
  signal.throwIfAborted()
  const second = await runFilterWorker({ basePath, full: true, ...fullPayload }, signal)
  if ('needsFull' in second) throw new Error('Filter worker could not build full filters')
  return second
}
