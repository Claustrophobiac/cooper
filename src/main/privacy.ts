import { speculative } from './pin-preload'
import { captureRequested, finishRequest, trackRequest } from './page-activity'
import { app, dialog, type BaseWindow, type Session, type WebContents } from 'electron'
import type { PermissionDecision, ProxySettings, Settings, SitePermissionKind } from '../shared/settings'
import type { PrivacyStats } from '../shared/types'
import type { AdBlock } from './adblock'
import { restoreGoogleUserAgent } from './ua'
import { keepYouTubeView } from './youtube-view'
import {
  buildProxyConfig,
  isThirdPartyRequest,
  shouldUpgradeToHttps,
  stripTrackingParameters,
  trimCrossSiteReferer
} from './privacy-rules'

import { PageCompatibility, siteOrigin } from './compatibility'
import { allowLocalRequest } from './local-files'
import { isCertificateError } from './tls-error-page'
import { isAllowedUiFileRequest, isExternalAppScheme } from './url-policy'
import { OPAQUE_TOP_ORIGIN } from '../shared/permission-keys'
import { safeDisplayHost } from '../shared/url'
import { InitiatorTracker, filterCookieHeader, isPotentiallyTrustworthyUrl } from './link-initiator'

const SAFE_AUTO_ALLOW_PERMISSIONS = new Set([
  'fullscreen',
  'pointerLock',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'screen-wake-lock'
])

/**
 * Computes a double-keyed, profile-scoped storage key for site permissions:
 * - Same-origin top-level grants in the default profile keep plain `origin` for backwards compatibility.
 * - Cross-origin iframes are double-keyed as `${topOrigin} -> ${requestingOrigin}` so an embed cannot
 *   silently inherit a permission granted to its origin as a top-level site.
 * - Isolated spaces prefix their partition so grants never bleed across profiles.
 */
export function permissionStorageKey(opts: {
  topOrigin: string
  requestingOrigin: string
  partition?: string
}): string {
  const base =
    opts.topOrigin && opts.topOrigin !== opts.requestingOrigin
      ? `${opts.topOrigin} -> ${opts.requestingOrigin}`
      : opts.requestingOrigin
  return opts.partition ? `${opts.partition}|${base}` : base
}

const PERMISSION_LABELS: Record<SitePermissionKind, string> = {
  camera: 'your camera',
  microphone: 'your microphone',
  geolocation: 'your location',
  notifications: 'notifications',
  clipboard: 'your clipboard'
}

/**
 * Transport-level errors that indicate an HTTPS-First upgraded host does not serve HTTPS
 * on port 443 and may fall back to HTTP. TLS certificate validation errors (-200..-299)
 * are excluded so invalid/self-signed certificates are never silently downgraded to HTTP.
 */
export const HTTPS_FALLBACK_ERRORS = new Set([
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -102, // ERR_CONNECTION_REFUSED
  -107, // ERR_SSL_PROTOCOL_ERROR
  -112, // ERR_NO_SSL_VERSIONS_ENABLED
  -113, // ERR_SSL_VERSION_OR_CIPHER_MISMATCH
  -118 // ERR_CONNECTION_TIMED_OUT
])

export function shouldFallbackToHttp(errorCode: number): boolean {
  return HTTPS_FALLBACK_ERRORS.has(errorCode)
}

function withoutHeader<T>(headers: Record<string, T>, name: string): Record<string, T> {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== name))
}

function hostOf(rawUrl: string): string {
  return safeDisplayHost(rawUrl)
}

function mapElectronPermission(permission: string, mediaTypes?: string[]): SitePermissionKind[] | 'allow' | 'deny' {
  if (SAFE_AUTO_ALLOW_PERMISSIONS.has(permission)) return 'allow'
  if (permission === 'media') {
    const types = mediaTypes && mediaTypes.length > 0 ? mediaTypes : ['video', 'audio']
    const out: SitePermissionKind[] = []
    if (types.includes('video')) out.push('camera')
    if (types.includes('audio')) out.push('microphone')
    return out.length > 0 ? out : ['camera', 'microphone']
  }
  if (permission === 'geolocation') return ['geolocation']
  if (permission === 'notifications') return ['notifications']
  if (permission === 'clipboard-read') return ['clipboard']
  // Unknown / low-level hardware permissions (usb, hid, serial, bluetooth, midi) default to deny.
  return 'deny'
}

function formatKindsLabel(kinds: SitePermissionKind[]): string {
  const labels = kinds.map((k) => PERMISSION_LABELS[k])
  if (labels.length === 1) return labels[0]
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/**
 * Coordinates every session-level privacy feature in one webRequest & permissions pipeline:
 * - Ad & tracker blocking (with allowlist + custom filters via AdBlock)
 * - Third-party cookie blocking
 * - Click-tracker URL parameter stripping
 * - Global Privacy Control (Sec-GPC + DNT)
 * - Cross-site Referer trimming
 * - HTTPS-First upgrades with automatic HTTP fallback
 * - Per-origin site permission prompts & saved choices
 * - Proxy configuration & WebRTC IP protection
 */
export class PrivacyManager {
  private compatibility = new Map<number, PageCompatibility>()

  pageCompatibility(id?: number): PageCompatibility | undefined {
    return id === undefined ? undefined : this.compatibility.get(id)
  }

  private sessions = new Set<Session>()
  private sessionPartitions = new WeakMap<Session, string>()
  private ignoredWebContents = new Set<number>()
  private uiRendererDir: string | null = null
  private pageUrls = new Map<number, string>()
  /** The local file each tab really opened. Pages can rewrite their live address with history.replaceState. */
  private localDocuments = new Map<number, string>()
  private httpsUpgradedHosts = new Map<number, { host: string; originalHttpUrl: string }>()
  private httpsFailedHosts = new Set<string>()
  private initiators = new InitiatorTracker()
  private fullscreenRequestUrls = new Map<number, { url: string; at: number }>()
  private pendingPrompts = new Map<string, Promise<boolean>>()
  private externalPrompts = new WeakSet<WebContents>()
  private lastProxyJson = ''
  private lastWebrtcIpProtection: boolean | undefined = undefined
  private lastAdblockKey = ''
  private lastHookMode = ''

  private blockedRequests = 0
  private strippedLinks = 0
  private upgradedHttps = 0

  constructor(
    private adblock: AdBlock,
    private getSettings: () => Settings,
    private savePermission: (origin: string, kinds: SitePermissionKind[], decision: PermissionDecision) => void,
    private getWindow: () => BaseWindow | null,
    private readonly nativeUserAgent: string,
    private onCertificateError?: (
      wc: WebContents,
      info: { url: string; originalHttpUrl?: string; errorCode: number; errorDescription: string }
    ) => void
  ) {
    this.adblock.setIgnoreCheck((wcId) => this.ignoredWebContents.has(wcId) || !!this.pageCompatibility(wcId)?.exceptions.has('ads'))
  }

  getStats(): PrivacyStats {
    return {
      filters: this.adblock.updates.status,
      blockedRequests: this.blockedRequests,
      strippedLinks: this.strippedLinks,
      upgradedHttps: this.upgradedHttps,
      customFilterCount: this.adblock.getCustomFilterCount()
    }
  }

  /** Syncs adblock configuration, proxy rules, and live WebContents policies from current settings. */
  syncSettings(webContentsList: Iterable<WebContents>): void {
    const s = this.getSettings()
    const adblockKey = JSON.stringify([s.adBlock, s.adBlockAllowlist, s.adBlockCustomFiltersEnabled, s.adBlockCustomFilters])
    if (adblockKey !== this.lastAdblockKey) {
      this.lastAdblockKey = adblockKey
      this.adblock.configure({
        enabled: s.adBlock,
        allowlist: s.adBlockAllowlist,
        customFiltersEnabled: s.adBlockCustomFiltersEnabled,
        customFilters: s.adBlockCustomFilters
      })
    }
    if (s.webrtcIpProtection !== this.lastWebrtcIpProtection) {
      this.lastWebrtcIpProtection = s.webrtcIpProtection
      for (const wc of webContentsList) {
        if (!wc.isDestroyed()) this.applyWebRTC(wc)
      }
    }
    const hookMode = `${+s.globalPrivacyControl}${+s.blockThirdPartyCookies}${+s.trimReferrer}${+s.adBlock}`
    if (hookMode !== this.lastHookMode) {
      this.lastHookMode = hookMode
      for (const ses of this.sessions) this.syncHeaderHooks(ses)
    }
    const proxyJson = JSON.stringify(s.proxy)
    if (proxyJson !== this.lastProxyJson) {
      this.lastProxyJson = proxyJson
      void this.applyProxy(s.proxy)
    }
  }

  /** Restricts `file://` requests from ignored Cooper UI views strictly to Cooper's renderer directory. */
  setUiRendererDir(dir: string): void {
    this.uiRendererDir = dir
  }

  /** Marks an internal Cooper UI WebContents so privacy/adblock hooks never touch it. */
  ignoreWebContents(wc: WebContents): void {
    const id = wc.id
    this.ignoredWebContents.add(id)
    wc.once('destroyed', () => this.ignoredWebContents.delete(id))
  }

  /** Explicitly allows HTTP fallback for `host` after the user clicks Continue on the TLS warning. */
  allowHttpDowngradeForHost(host: string): void {
    const clean = hostOf(host)
    if (!clean) return
    if (this.httpsFailedHosts.size >= 1000) this.httpsFailedHosts.clear()
    this.httpsFailedHosts.add(clean)
  }

  /** Preserves an active HTTPS-First upgrade record across an explicit Retry on a TLS warning. */
  preserveHttpsUpgrade(wcId: number, httpsUrl: string, originalHttpUrl: string): void {
    const host = hostOf(httpsUrl)
    if (!host) return
    this.httpsUpgradedHosts.set(wcId, { host, originalHttpUrl })
  }

  /** Arms a one-shot page initiator for the load of `targetUrl` about to start on `wcId`. */
  setNavigationInitiator(wcId: number, initiatorUrl: string, targetUrl: string): void {
    if (!initiatorUrl) return
    this.initiators.arm(wcId, initiatorUrl, targetUrl)
  }

  /** Clears any pending or active navigation initiator for `wcId` (e.g. user-typed loads). */
  clearNavigationInitiator(wcId: number): void {
    this.initiators.clear(wcId)
  }

  /** Consumes the most recent trusted fullscreen-requesting frame URL for `wcId`, if fresh. */
  consumeFullscreenRequestUrl(wcId: number): string | undefined {
    const rec = this.fullscreenRequestUrls.get(wcId)
    this.fullscreenRequestUrls.delete(wcId)
    if (!rec || Date.now() - rec.at > 5000) return undefined
    return rec.url
  }

  /** Attaches WebRTC policy & HTTPS-first fallback listener to a page/pin/peek WebContents. */
  attachWebContents(wc: WebContents): void {
    const wcId = wc.id
    if (this.compatibility.has(wcId)) return
    this.applyWebRTC(wc)
    const page = new PageCompatibility()
    this.compatibility.set(wcId, page)
    wc.on('did-navigate', (_event, url) => {
      if (page.origin !== siteOrigin(url)) page.begin(url)
      if (url.startsWith('file:')) {
        this.pageUrls.set(wcId, url)
        this.localDocuments.set(wcId, url)
      } else if (!/^(about|blob|data):/i.test(url)) {
        // A local page can turn itself into a blank or blob page, which stays bound to its folder.
        this.localDocuments.delete(wcId)
      }
      this.initiators.onCommitted(wcId, url)
    })
    wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      const upgraded = this.httpsUpgradedHosts.get(wcId)
      let originalHttpUrl: string | undefined
      if (upgraded && hostOf(validatedURL) === upgraded.host) {
        this.httpsUpgradedHosts.delete(wcId)
        if (shouldFallbackToHttp(errorCode)) {
          if (this.httpsFailedHosts.size >= 1000) this.httpsFailedHosts.clear()
          this.httpsFailedHosts.add(upgraded.host)
          if (!wc.isDestroyed()) void wc.loadURL(upgraded.originalHttpUrl).catch(() => {})
          return
        }
        originalHttpUrl = upgraded.originalHttpUrl
      }
      if (
        isCertificateError(errorCode) &&
        !this.isAgentWc?.(wcId) &&
        !speculative.has(wc) &&
        !wc.isDestroyed() &&
        validatedURL.startsWith('https://')
      ) {
        this.onCertificateError?.(wc, { url: validatedURL, originalHttpUrl, errorCode, errorDescription })
      }
    })
    wc.on('did-finish-load', () => {
      this.httpsUpgradedHosts.delete(wcId)
    })
    wc.on('destroyed', () => {
      this.compatibility.delete(wcId)
      this.pageUrls.delete(wcId)
      this.localDocuments.delete(wcId)
      this.httpsUpgradedHosts.delete(wcId)
      this.initiators.clear(wcId)
      this.fullscreenRequestUrls.delete(wcId)
    })
  }

  private isAgentWc?: (wcId: number) => boolean
  private shouldBlockAgentRequest?: (
    ses: Session,
    wcId: number | undefined,
    url: string
  ) => boolean | Promise<boolean>
  private networkObserver?: (details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails) => void

  setAgentHooks(
    isAgentWc: (wcId: number) => boolean,
    networkObserver: (details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails) => void,
    shouldBlockAgentRequest?: (
      ses: Session,
      wcId: number | undefined,
      url: string
    ) => boolean | Promise<boolean>
  ): void {
    this.isAgentWc = isAgentWc
    this.networkObserver = networkObserver
    this.shouldBlockAgentRequest = shouldBlockAgentRequest
  }

  isAgentWebContents(wcId: number): boolean {
    return Boolean(this.isAgentWc?.(wcId))
  }

  /** Where answers for a page, or a frame inside it, are saved. Null for pages that can't have any. */
  permissionKey(ses: Session, topUrl: string, requestingUrl: string): string | null {
    const requestingOrigin = siteOrigin(requestingUrl)
    if (!requestingOrigin) return null
    return permissionStorageKey({
      topOrigin: topUrl ? siteOrigin(topUrl) || OPAQUE_TOP_ORIGIN : requestingOrigin,
      requestingOrigin,
      partition: this.sessionPartitions.get(ses)
    })
  }

  permissionState(ses: Session, topUrl: string, frameUrl: string, kind: SitePermissionKind): 'granted' | 'denied' | 'prompt' {
    const key = this.permissionKey(ses, topUrl, frameUrl)
    if (!key) return 'denied'
    const s = this.getSettings()
    if (kind === 'notifications' && !s.allowNotifications) return 'denied'
    const decision = s.sitePermissions[key]?.[kind]
    if (decision === 'allow') return 'granted'
    if (decision === 'deny') return 'denied'
    return 'prompt'
  }

  /** Hooks a session once for webRequest, permissions, adblock cosmetics, YouTube's view choice, and proxy. */
  hookSession(ses: Session, partition?: string): void {
    if (partition) this.sessionPartitions.set(ses, partition)
    if (this.sessions.has(ses)) return
    this.sessions.add(ses)
    this.adblock.add(ses)
    keepYouTubeView(ses)
    const initialSettings = this.getSettings()
    if (initialSettings.proxy.mode !== 'system') {
      void ses.setProxy(buildProxyConfig(initialSettings.proxy)).catch((err) => {
        console.error('[privacy] setProxy failed', err)
      })
    }

    const httpUrls = ['http://*/*', 'https://*/*']

    const finish = (details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails) => {
      if (details.resourceType === 'mainFrame' && details.webContentsId !== undefined) {
        this.initiators.onRequestFinished(details.webContentsId, details.id)
      }
      finishRequest(details)
      this.pageCompatibility(details.webContentsId)?.finish(details)
      this.networkObserver?.(details)
    }
    ses.webRequest.onCompleted({ urls: httpUrls }, finish)
    ses.webRequest.onErrorOccurred({ urls: httpUrls }, finish)
    // 1. onBeforeRequest: HTTPS-First, click-tracker stripping, AdBlock, and Agent SSRF (incl. ws/wss & Service Workers)
    ses.webRequest.onBeforeRequest({ urls: [...httpUrls, 'ws://*/*', 'wss://*/*', 'file:///*'] }, (details, callback) => {
      const wcId = details.webContentsId
      const internal = wcId !== undefined && this.ignoredWebContents.has(wcId)
      if (details.url.startsWith('file:')) {
        if (internal) {
          const allowedUiFile = !this.uiRendererDir || isAllowedUiFileRequest(details.url, this.uiRendererDir)
          callback({ cancel: !allowedUiFile })
          return
        }
        // Never the live address or referrer: the page controls both.
        const localDocument = wcId !== undefined ? this.localDocuments.get(wcId) : undefined
        const pageUrl = localDocument ?? (wcId !== undefined ? this.pageUrls.get(wcId) : undefined)
        const allowed = allowLocalRequest(details, pageUrl)
        if (allowed && details.resourceType === 'mainFrame' && wcId !== undefined && !localDocument) {
          this.httpsUpgradedHosts.delete(wcId)
          this.pageUrls.set(wcId, details.url)
        }
        callback({ cancel: !allowed })
        return
      }
      const isWebSocket = details.url.startsWith('ws:') || details.url.startsWith('wss:')
      if (internal) {
        callback({})
        return
      }
      const continueAfterAgentCheck = () => {
        if (isWebSocket) {
          callback({})
          return
        }
        trackRequest(details)
        const s = this.getSettings()

        if (details.resourceType === 'mainFrame') {
          this.pageCompatibility(wcId)?.begin(details.url, details.id)
          if (wcId !== undefined) {
            this.initiators.claim(wcId, details.id, details.url)
            // Preserve the upgrade record when Electron re-enters onBeforeRequest for the
            // redirected https:// navigation of the same host.
            const upgraded = this.httpsUpgradedHosts.get(wcId)
            const isUpgradedFollowup =
              Boolean(upgraded) &&
              details.url.startsWith('https://') &&
              hostOf(details.url) === upgraded!.host
            if (!isUpgradedFollowup) this.httpsUpgradedHosts.delete(wcId)
            this.pageUrls.set(wcId, details.url)
          }

          // HTTPS-First upgrade on main-frame http:// navigations
          if (s.httpsFirst && details.url.startsWith('http://')) {
            const upgraded = shouldUpgradeToHttps(details.url, this.httpsFailedHosts)
            if (upgraded) {
              let finalUrl = upgraded
              if (s.stripTrackingParams) {
                const stripped = stripTrackingParameters(upgraded)
                if (stripped.removed > 0) {
                  finalUrl = stripped.url
                  this.strippedLinks++
                }
              }
              if (wcId !== undefined) {
                this.httpsUpgradedHosts.set(wcId, { host: hostOf(details.url), originalHttpUrl: details.url })
                this.pageUrls.set(wcId, finalUrl)
              }
              this.upgradedHttps++
              callback({ redirectURL: finalUrl })
              return
            }
          }

          // Click-tracker parameter stripping on main-frame navigations
          if (s.stripTrackingParams) {
            const stripped = stripTrackingParameters(details.url)
            if (stripped.removed > 0) {
              if (wcId !== undefined) this.pageUrls.set(wcId, stripped.url)
              this.strippedLinks++
              callback({ redirectURL: stripped.url })
              return
            }
          }

          callback({})
          return
        }

        // Sub-resources: Ad & tracker blocking
        const pageUrl = (wcId !== undefined ? this.pageUrls.get(wcId) : '') || details.referrer || ''
        const page = this.pageCompatibility(wcId)
        if (page?.exceptions.has('ads')) return callback({})
        const res = this.adblock.matchRequest(details, pageUrl)
        if (res.blocked) {
          this.blockedRequests++
          if (page) page.blocked++
        }
        if (res.redirectURL) {
          callback({ redirectURL: res.redirectURL })
        } else if (res.cancel) {
          callback({ cancel: true })
        } else {
          callback({})
        }
      }

      const agentCheck = this.shouldBlockAgentRequest?.(ses, wcId, details.url)
      if (agentCheck === true) {
        callback({ cancel: true })
        return
      }
      if (agentCheck && typeof agentCheck === 'object' && typeof agentCheck.then === 'function') {
        void agentCheck.then(
          (blocked) => {
            if (blocked) callback({ cancel: true })
            else continueAfterAgentCheck()
          },
          () => callback({ cancel: true })
        )
        return
      }
      continueAfterAgentCheck()
    })

    // 2 & 3. Dynamic header hooks (only registered for the resource types active settings need)
    this.syncHeaderHooks(ses)

    // 4. Permission checks (synchronous query from navigator.permissions.query, etc.)
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
      if (wc && (speculative.has(wc) || this.isAgentWc?.(wc.id))) return false
      const mapped = mapElectronPermission(permission, details?.mediaType ? [details.mediaType] : undefined)
      if (mapped === 'allow') return true
      if (mapped === 'deny') return false
      const s = this.getSettings()
      if (mapped.includes('notifications') && !s.allowNotifications) return false
      const reqOrigin = siteOrigin(requestingOrigin)
      if (!reqOrigin) return false
      const rawTop = details?.embeddingOrigin || (wc && !wc.isDestroyed() ? wc.getURL() : '')
      const topOrigin = rawTop ? siteOrigin(rawTop) || OPAQUE_TOP_ORIGIN : reqOrigin
      const storageKey = permissionStorageKey({
        topOrigin,
        requestingOrigin: reqOrigin,
        partition: this.sessionPartitions.get(ses)
      })
      const saved = s.sitePermissions[storageKey]
      if (!saved) return false
      return mapped.every((k) => saved[k] === 'allow')
    })

    // 5. Permission requests (interactive prompt + persistence)
    ses.setPermissionRequestHandler((wc, permission, respond, details) => {
      if (this.isAgentWc?.(wc.id)) { respond(false); return }
      if (speculative.has(wc)) { respond(false); speculative.get(wc)?.(); return }
      const callback = (allowed: boolean) => {
        if (allowed && permission === 'media') captureRequested.add(wc)
        respond(allowed)
      }
      if (permission === 'openExternal') {
        const { externalURL } = details as Electron.OpenExternalPermissionRequest
        void this.confirmExternal(wc, externalURL ?? '', details.requestingUrl).then(callback)
        return
      }
      const mediaTypes = 'mediaTypes' in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : undefined
      const mapped = mapElectronPermission(permission, mediaTypes)
      if (mapped === 'allow') {
        if (permission === 'fullscreen' && details.requestingUrl) {
          this.fullscreenRequestUrls.set(wc.id, { url: details.requestingUrl, at: Date.now() })
        }
        callback(true)
        return
      }
      if (mapped === 'deny') {
        callback(false)
        return
      }

      const s = this.getSettings()
      if (mapped.includes('notifications') && !s.allowNotifications) {
        callback(false)
        return
      }

      const reqOrigin = siteOrigin(details.requestingUrl || (!wc.isDestroyed() ? wc.getURL() : ''))
      if (!reqOrigin) {
        callback(false)
        return
      }
      const rawTop = !wc.isDestroyed() ? wc.getURL() : ''
      const topOrigin = rawTop ? siteOrigin(rawTop) || OPAQUE_TOP_ORIGIN : reqOrigin
      const storageKey = permissionStorageKey({
        topOrigin,
        requestingOrigin: reqOrigin,
        partition: this.sessionPartitions.get(ses)
      })

      const saved = s.sitePermissions[storageKey]
      if (saved) {
        if (mapped.some((k) => saved[k] === 'deny')) {
          callback(false)
          return
        }
        if (mapped.every((k) => saved[k] === 'allow')) {
          callback(true)
          return
        }
      }

      const key = `${storageKey}|${mapped.join(',')}`
      const existing = this.pendingPrompts.get(key)
      if (existing) {
        void existing.then(callback)
        return
      }

      const reqHost = hostOf(reqOrigin) || reqOrigin
      const topHost = hostOf(topOrigin) || topOrigin
      const subject = topOrigin !== reqOrigin ? `“${reqHost}” (embedded in ${topHost})` : `“${reqHost}”`
      const ask = (async (): Promise<boolean> => {
        const win = this.getWindow()
        const opts: Electron.MessageBoxOptions = {
          type: 'question',
          message: `Allow ${subject} to use ${formatKindsLabel(mapped)}?`,
          detail: 'You can change or forget site permissions anytime in Settings → Privacy.',
          buttons: ['Allow', 'Block', 'Allow Once'],
          // A page can time this against typing, so Enter must not allow it.
          defaultId: 1,
          cancelId: 1
        }
        const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
        if (response === 0) {
          this.savePermission(storageKey, mapped, 'allow')
          return true
        }
        if (response === 2) {
          return true
        }
        this.savePermission(storageKey, mapped, 'deny')
        return false
      })()

      this.pendingPrompts.set(key, ask)
      void ask.finally(() => this.pendingPrompts.delete(key)).then(callback)
    })
  }

  /** Asks before a page hands a link to another app. Answers aren't remembered. */
  async confirmExternal(wc: WebContents, url: string, requestingUrl: string): Promise<boolean> {
    if (!isExternalAppScheme(url)) return false
    // One question at a time, and a pause after Cancel, so a page can't keep asking.
    if (this.externalPrompts.has(wc)) return false
    const target = app.getApplicationNameForProtocol(url)
    if (!target) return false
    this.externalPrompts.add(wc)
    const win = this.getWindow()
    const opts: Electron.MessageBoxOptions = {
      type: 'question',
      message: `Open “${target}”?`,
      detail: `${hostOf(requestingUrl) || 'This page'} wants to open a ${url.split(':')[0]} link in another app.`,
      buttons: ['Open', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    }
    try {
      const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
      if (response === 0) this.externalPrompts.delete(wc)
      else setTimeout(() => this.externalPrompts.delete(wc), 5000).unref()
      return response === 0
    } catch {
      this.externalPrompts.delete(wc)
      return false
    }
  }

  /** Registers `onBeforeSendHeaders`, and `onHeadersReceived` for the resource types the settings need. */
  private syncHeaderHooks(ses: Session): void {
    const s0 = this.getSettings()
    const httpUrls = ['http://*/*', 'https://*/*']

    // 2. Outgoing headers. Cooper's own views load icons and artwork for every profile, so they never send cookies.
    ses.webRequest.onBeforeSendHeaders({ urls: httpUrls }, (details, callback) => {
      if (details.webContentsId !== undefined && this.ignoredWebContents.has(details.webContentsId)) {
        callback({ requestHeaders: withoutHeader(details.requestHeaders, 'cookie') })
        return
      }
      const s = this.getSettings()
      const headers = details.requestHeaders
      let modified = restoreGoogleUserAgent(details.url, headers, this.nativeUserAgent)

      if (s.globalPrivacyControl) {
        headers['Sec-GPC'] = '1'
        headers['DNT'] = '1'
        modified = true
      }

      const page = this.pageCompatibility(details.webContentsId)
      const checkCookies = !page?.exceptions.has('cookies') && s.blockThirdPartyCookies && details.resourceType !== 'mainFrame'
      const checkReferer = s.trimReferrer && !page?.exceptions.has('referrer')
      if (checkCookies || checkReferer) {
        let cookieKeys: string[] | null = null
        let refererKey: string | null = null
        for (const key in headers) {
          const lower = key.toLowerCase()
          if (checkCookies && lower === 'cookie') {
            ;(cookieKeys ??= []).push(key)
          } else if (checkReferer && lower === 'referer') {
            refererKey = key
          }
        }
        if (cookieKeys) {
          const pageUrl =
            (details.webContentsId !== undefined ? this.pageUrls.get(details.webContentsId) : '') ||
            details.referrer ||
            ''
          if (isThirdPartyRequest(details.url, pageUrl)) {
            if (page) page.cookies++
            for (const k of cookieKeys) delete headers[k]
            modified = true
          }
        }
        if (refererKey !== null) {
          const trimmed = trimCrossSiteReferer(headers[refererKey], details.url)
          if (trimmed !== null) {
            if (page) page.referrers++
            headers[refererKey] = trimmed
            modified = true
          }
        }
      }

      if (details.resourceType === 'mainFrame' && details.webContentsId !== undefined) {
        const init = this.initiators.onMainFrameRequest(
          details.webContentsId,
          details.id,
          details.url,
          details.method ?? 'GET'
        )
        if (init) {
          let existingSfsKey: string | null = null
          const cookieKeys: string[] = []
          for (const key in headers) {
            const lower = key.toLowerCase()
            if (lower === 'sec-fetch-site') existingSfsKey = key
            else if (lower === 'cookie') cookieKeys.push(key)
          }
          if (existingSfsKey !== null || isPotentiallyTrustworthyUrl(details.url)) {
            if (existingSfsKey !== null) delete headers[existingSfsKey]
            headers['Sec-Fetch-Site'] = init.secFetchSite
            modified = true
          }
          if ((init.withholdStrict || init.withholdLax) && cookieKeys.length > 0) {
            const rawCookie = cookieKeys.map((k) => headers[k]).filter(Boolean).join('; ')
            const cookieLookup =
              ses.cookies && typeof ses.cookies.get === 'function'
                ? ses.cookies.get({ url: details.url })
                : Promise.reject(new Error('cookies.get unavailable'))
            void cookieLookup.then(
              (matched) => {
                const filtered = filterCookieHeader(rawCookie, matched, {
                  stripStrict: init.withholdStrict,
                  stripLax: init.withholdLax
                })
                for (const k of cookieKeys) delete headers[k]
                if (filtered) headers['Cookie'] = filtered
                callback({ requestHeaders: headers })
              },
              () => {
                // Fail closed if cookie store lookup fails on a cross-site navigation.
                for (const k of cookieKeys) delete headers[k]
                callback({ requestHeaders: headers })
              }
            )
            return
          }
        }
      }

      callback(modified ? { requestHeaders: headers } : {})
    })

    // 3. onHeadersReceived: 3P Set-Cookie blocking + AdBlock CSP injection
    // Even with content filtering off, speculative frames cannot start downloads.
    {
      const filter = s0.blockThirdPartyCookies
        ? { urls: httpUrls }
        : { urls: httpUrls, types: ['mainFrame' as const, 'subFrame' as const, 'image' as const] }
      ses.webRequest.onHeadersReceived(filter, (details, callback) => {
        const defer = details.webContents && speculative.get(details.webContents)
        if (defer && Object.entries(details.responseHeaders ?? {}).some(([name, values]) =>
          name.toLowerCase() === 'content-disposition' && values.some(v => /^\s*attachment\b/i.test(v)))) {
          callback({ cancel: true })
          defer()
          return
        }
        if (details.webContentsId !== undefined && this.ignoredWebContents.has(details.webContentsId)) {
          callback(details.responseHeaders ? { responseHeaders: withoutHeader(details.responseHeaders, 'set-cookie') } : {})
          return
        }
        const s = this.getSettings()
        const responseHeaders = details.responseHeaders
        if (!responseHeaders) {
          callback({})
          return
        }

        let modified = false
        let pageUrl: string | null = null
        const getPageUrl = () => {
          if (pageUrl === null) {
            pageUrl =
              (details.webContentsId !== undefined ? this.pageUrls.get(details.webContentsId) : '') ||
              details.referrer ||
              ''
          }
          return pageUrl
        }

        const page = this.pageCompatibility(details.webContentsId)
        if (!page?.exceptions.has('cookies') && s.blockThirdPartyCookies && details.resourceType !== 'mainFrame') {
          let setCookieKeys: string[] | null = null
          for (const key in responseHeaders) {
            if (key.toLowerCase() === 'set-cookie') (setCookieKeys ??= []).push(key)
          }
          if (setCookieKeys && isThirdPartyRequest(details.url, getPageUrl())) {
            if (page) page.cookies++
            for (const k of setCookieKeys) delete responseHeaders[k]
            modified = true
          }
        }

        if (!page?.exceptions.has('ads') && (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame')) {
          const rawCsp = this.adblock.getCspDirectives(details, getPageUrl())
          if (rawCsp) {
            const filterPolicy = rawCsp
              .split(';')
              .map((c) => c.trim())
              .filter(Boolean)
              .join('; ')
            if (filterPolicy) {
              // Preserve the site's own CSP header values untouched and append the filter policy as a
              // separate header value so Chromium intersects them instead of letting the filter override a stricter site CSP.
              const existing: string[] = []
              for (const name in responseHeaders) {
                if (name.toLowerCase() === 'content-security-policy') {
                  existing.push(...responseHeaders[name])
                  delete responseHeaders[name]
                }
              }
              existing.push(filterPolicy)
              responseHeaders['content-security-policy'] = existing
              modified = true
            }
          }
        }

        callback(modified ? { responseHeaders } : {})
      })
    }
  }

  /** Applies proxy config across every tracked session. */
  async applyProxy(proxy: ProxySettings): Promise<void> {
    const cfg = buildProxyConfig(proxy)
    await Promise.all(
      [...this.sessions].map((ses) =>
        ses.setProxy(cfg).catch((err) => console.error('[privacy] setProxy failed', err))
      )
    )
  }

  /** Strips tracking params from a URL when copying links, if enabled. */
  cleanLinkForCopy(url: string): string {
    if (!this.getSettings().stripTrackingParams) return url
    return stripTrackingParameters(url).url
  }

  private applyWebRTC(wc: WebContents): void {
    const policy = this.getSettings().webrtcIpProtection ? 'disable_non_proxied_udp' : 'default'
    try {
      wc.setWebRTCIPHandlingPolicy(policy)
    } catch {
      // Ignore if webContents is tearing down.
    }
  }
}
