import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron'
import { ipcMain, type OnBeforeRequestListenerDetails, type OnHeadersReceivedListenerDetails, type Session } from 'electron'
import createFilterWorker from './filter-worker?nodeWorker'
import { createRequire } from 'node:module'
import { countCustomFilterRules, hostMatchesAllowlist } from './privacy-rules'
import { FilterUpdates, type FilterBuild } from './filter-updates'

const CHANNELS = {
  inject: '@ghostery/adblocker/inject-cosmetic-filters',
  mutation: '@ghostery/adblocker/is-mutation-observer-enabled'
} as const

function resolvePreloadPath(): string | null {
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
          this.customBlocker = ElectronBlocker.parse(this.customFiltersSource, {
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

  private registerCosmeticIpc(): void {
    if (this.ipcRegistered) return
    this.ipcRegistered = true
    ipcMain.removeHandler(CHANNELS.mutation)
    ipcMain.removeHandler(CHANNELS.inject)

    ipcMain.handle(CHANNELS.mutation, async (event) => {
      if (!this.enabled || event.sender.isDestroyed()) return false
      if (this.isIgnoredWc?.(event.sender.id)) return false
      const senderUrl = event.sender.getURL()
      if (!senderUrl.startsWith('http://') && !senderUrl.startsWith('https://')) return false
      if (this.isAllowlisted(senderUrl)) return false
      return Boolean(
        this.blocker?.config.enableMutationObserver ||
          (this.customFiltersEnabled && this.customBlocker?.config.enableMutationObserver)
      )
    })

    ipcMain.handle(CHANNELS.inject, async (event, url: string, msg?: unknown) => {
      if (!this.enabled || event.sender.isDestroyed()) return
      if (this.isIgnoredWc?.(event.sender.id)) return
      const senderUrl = event.sender.getURL()
      if (!senderUrl.startsWith('http://') && !senderUrl.startsWith('https://')) return
      if (this.isAllowlisted(senderUrl) || this.isAllowlisted(url)) return
      if (this.blocker) {
        await this.blocker.onInjectCosmeticFilters(event, url, msg as never)
      }
      if (this.customFiltersEnabled && this.customBlocker) {
        await this.customBlocker.onInjectCosmeticFilters(event, url, msg as never)
      }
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

function buildFilters(basePath: string, full: boolean, signal: AbortSignal): Promise<FilterBuild> {
  return new Promise((resolve, reject) => {
    const worker = createFilterWorker({ workerData: { basePath, full } })
    const cancel = () => { void worker.terminate() }
    const timeout = setTimeout(cancel, 90_000)
    signal.addEventListener('abort', cancel, { once: true })
    worker.once('message', (result: FilterBuild) => {
      resolve(result)
      cancel()
    })
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      reject(new Error('Filter worker exited before completing'))
    })
  })
}
