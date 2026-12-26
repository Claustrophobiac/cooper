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

const SAFE_AUTO_ALLOW_PERMISSIONS = new Set([
  'fullscreen',
  'pointerLock',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'window-management',
  'screen-wake-lock',
  'idle-detection'
])

const PERMISSION_LABELS: Record<SitePermissionKind, string> = {
  camera: 'your camera',
  microphone: 'your microphone',
  geolocation: 'your location',
  notifications: 'notifications',
  clipboard: 'your clipboard'
}

/** Network error codes that indicate an HTTPS upgrade failed and should fall back to HTTP. */
const HTTPS_FALLBACK_ERRORS = new Set([
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -102, // ERR_CONNECTION_REFUSED
  -107, // ERR_SSL_PROTOCOL_ERROR
  -112, // ERR_NO_SSL_VERSIONS_ENABLED
  -113, // ERR_SSL_VERSION_OR_CIPHER_MISMATCH
  -118, // ERR_CONNECTION_TIMED_OUT
  -200, // ERR_CERT_COMMON_NAME_INVALID
  -201, // ERR_CERT_DATE_INVALID
  -202, // ERR_CERT_AUTHORITY_INVALID
  -207, // ERR_CERT_INVALID
  -210 // ERR_CERT_NON_UNIQUE_NAME
])

function withoutHeader<T>(headers: Record<string, T>, name: string): Record<string, T> {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== name))
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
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
  private ignoredWebContents = new Set<number>()
  private pageUrls = new Map<number, string>()
  private httpsUpgradedHosts = new Map<number, { host: string; originalHttpUrl: string }>()
  private httpsFailedHosts = new Set<string>()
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
    private readonly nativeUserAgent: string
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

  /** Marks an internal Cooper UI WebContents so privacy/adblock hooks never touch it. */
  ignoreWebContents(wc: WebContents): void {
    const id = wc.id
    this.ignoredWebContents.add(id)
    wc.once('destroyed', () => this.ignoredWebContents.delete(id))
  }

  /** Attaches WebRTC policy & HTTPS-first fallback listener to a page/pin/peek WebContents. */
  attachWebContents(wc: WebContents): void {
    this.applyWebRTC(wc)
    const wcId = wc.id
    const page = new PageCompatibility()
    this.compatibility.set(wcId, page)
    wc.on('did-navigate', (_event, url) => {
      if (page.origin !== siteOrigin(url)) page.begin(url)
    })
    wc.on('did-fail-load', (_e, errorCode, _desc, validatedURL, isMainFrame) => {
      if (!isMainFrame || !HTTPS_FALLBACK_ERRORS.has(errorCode)) return
      const upgraded = this.httpsUpgradedHosts.get(wcId)
      if (!upgraded) return
      const failedHost = hostOf(validatedURL)
      if (failedHost !== upgraded.host) return
      this.httpsUpgradedHosts.delete(wcId)
      if (this.httpsFailedHosts.size >= 1000) this.httpsFailedHosts.clear()
      this.httpsFailedHosts.add(failedHost)
      if (!wc.isDestroyed()) void wc.loadURL(upgraded.originalHttpUrl).catch(() => {})
    })
    wc.on('did-finish-load', () => {
      this.httpsUpgradedHosts.delete(wcId)
    })
    wc.on('destroyed', () => {
      this.compatibility.delete(wcId)
      this.pageUrls.delete(wcId)
      this.httpsUpgradedHosts.delete(wcId)
    })
  }

  private isAgentWc?: (wcId: number) => boolean
  private networkObserver?: (details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails) => void

  setAgentHooks(
    isAgentWc: (wcId: number) => boolean,
    networkObserver: (details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails) => void
  ): void {
    this.isAgentWc = isAgentWc
    this.networkObserver = networkObserver
  }

  isAgentWebContents(wcId: number): boolean {
    return Boolean(this.isAgentWc?.(wcId))
  }

  permissionState(rawOrigin: string, kind: SitePermissionKind): 'granted' | 'denied' | 'prompt' {
    const origin = siteOrigin(rawOrigin)
    if (!origin) return 'denied'
    const s = this.getSettings()
    if (kind === 'notifications' && !s.allowNotifications) return 'denied'
    const decision = s.sitePermissions[origin]?.[kind]
    if (decision === 'allow') return 'granted'
    if (decision === 'deny') return 'denied'
    return 'prompt'
  }

  /** Hooks a session once for webRequest, permissions, adblock cosmetics, YouTube's view choice, and proxy. */
  hookSession(ses: Session): void {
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
      finishRequest(details)
      this.pageCompatibility(details.webContentsId)?.finish(details)
      this.networkObserver?.(details)
    }
    ses.webRequest.onCompleted({ urls: httpUrls }, finish)
    ses.webRequest.onErrorOccurred({ urls: httpUrls }, finish)
    // 1. onBeforeRequest: HTTPS-First, click-tracker stripping, and AdBlock
    ses.webRequest.onBeforeRequest({ urls: [...httpUrls, 'file:///*'] }, (details, callback) => {
      const wcId = details.webContentsId
      const internal = wcId !== undefined && this.ignoredWebContents.has(wcId)
      if (details.url.startsWith('file:')) {
        callback({ cancel: !internal && !allowLocalRequest(details) })
        return
      }
      trackRequest(details)
      if (internal) {
        callback({})
        return
      }
      const s = this.getSettings()

      if (details.resourceType === 'mainFrame') {
        this.pageCompatibility(wcId)?.begin(details.url, details.id)
        if (wcId !== undefined) this.pageUrls.set(wcId, details.url)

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
    })

    // 2 & 3. Dynamic header hooks (only registered for the resource types active settings need)
    this.syncHeaderHooks(ses)

    // 4. Permission checks (synchronous query from navigator.permissions.query, etc.)
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
      if (_wc && (speculative.has(_wc) || this.isAgentWc?.(_wc.id))) return false
      const mapped = mapElectronPermission(permission, details?.mediaType ? [details.mediaType] : undefined)
      if (mapped === 'allow') return true
      if (mapped === 'deny') return false
      const s = this.getSettings()
      if (mapped.includes('notifications') && !s.allowNotifications) return false
      const origin = siteOrigin(requestingOrigin)
      if (!origin) return false
      const saved = s.sitePermissions[origin]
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

      const origin = siteOrigin(details.requestingUrl || (!wc.isDestroyed() ? wc.getURL() : ''))
      if (!origin) {
        callback(false)
        return
      }

      const saved = s.sitePermissions[origin]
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

      const key = `${origin}|${mapped.join(',')}`
      const existing = this.pendingPrompts.get(key)
      if (existing) {
        void existing.then(callback)
        return
      }

      const hostLabel = hostOf(origin) || origin
      const ask = (async (): Promise<boolean> => {
        const win = this.getWindow()
        const opts: Electron.MessageBoxOptions = {
          type: 'question',
          message: `Allow “${hostLabel}” to use ${formatKindsLabel(mapped)}?`,
          detail: 'You can change or forget site permissions anytime in Settings → Privacy.',
          buttons: ['Allow', 'Block', 'Allow Once'],
          // A page can time this against typing, so Enter must not allow it.
          defaultId: 1,
          cancelId: 1
        }
        const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
        if (response === 0) {
          this.savePermission(origin, mapped, 'allow')
          return true
        }
        if (response === 2) {
          return true
        }
        this.savePermission(origin, mapped, 'deny')
        return false
      })()

      this.pendingPrompts.set(key, ask)
      void ask.finally(() => this.pendingPrompts.delete(key)).then(callback)
    })
  }

  /** Asks before a page hands a link to another app. Answers aren't remembered. */
  async confirmExternal(wc: WebContents, url: string, requestingUrl: string): Promise<boolean> {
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
            const policies = rawCsp
              .split(';')
              .map((c) => c.trim())
              .filter(Boolean)
            for (const name in responseHeaders) {
              if (name.toLowerCase() === 'content-security-policy') {
                policies.push(...responseHeaders[name])
                delete responseHeaders[name]
              }
            }
            responseHeaders['content-security-policy'] = [policies.join(';')]
            modified = true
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
