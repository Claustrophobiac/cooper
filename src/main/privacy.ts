import { dialog, type BaseWindow, type Session, type WebContents } from 'electron'
import type { PermissionDecision, ProxySettings, Settings, SitePermissionKind } from '../shared/settings'
import type { PrivacyStats } from '../shared/types'
import { AdBlock } from './adblock'
import {
  buildProxyConfig,
  isThirdPartyRequest,
  shouldUpgradeToHttps,
  stripTrackingParameters,
  trimCrossSiteReferer
} from './privacy-rules'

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

function originOf(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin
  } catch {
    // ignore
  }
  return ''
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
  // Unknown / low-level hardware permissions (usb, hid, serial, bluetooth, midi, openExternal) default to deny unless handled elsewhere.
  if (permission === 'openExternal') return 'allow'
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
  private sessions = new Set<Session>()
  private ignoredWebContents = new Set<number>()
  private pageUrls = new Map<number, string>()
  private httpsUpgradedHosts = new Map<number, { host: string; originalHttpUrl: string }>()
  private httpsFailedHosts = new Set<string>()
  private pendingPrompts = new Map<string, Promise<boolean>>()
  private lastProxyJson = ''

  private blockedRequests = 0
  private strippedLinks = 0
  private upgradedHttps = 0

  constructor(
    private adblock: AdBlock,
    private getSettings: () => Settings,
    private savePermission: (origin: string, kinds: SitePermissionKind[], decision: PermissionDecision) => void,
    private getWindow: () => BaseWindow | null
  ) {}

  getStats(): PrivacyStats {
    return {
      blockedRequests: this.blockedRequests,
      strippedLinks: this.strippedLinks,
      upgradedHttps: this.upgradedHttps,
      customFilterCount: this.adblock.getCustomFilterCount()
    }
  }

  /** Syncs adblock configuration, proxy rules, and live WebContents policies from current settings. */
  syncSettings(webContentsList: Iterable<WebContents>): void {
    const s = this.getSettings()
    this.adblock.configure({
      enabled: s.adBlock,
      allowlist: s.adBlockAllowlist,
      customFiltersEnabled: s.adBlockCustomFiltersEnabled,
      customFilters: s.adBlockCustomFilters
    })
    for (const wc of webContentsList) {
      if (!wc.isDestroyed()) this.applyWebRTC(wc)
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
    wc.on('did-fail-load', (_e, errorCode, _desc, validatedURL, isMainFrame) => {
      if (!isMainFrame || !HTTPS_FALLBACK_ERRORS.has(errorCode)) return
      const upgraded = this.httpsUpgradedHosts.get(wcId)
      if (!upgraded) return
      const failedHost = hostOf(validatedURL)
      if (failedHost !== upgraded.host) return
      this.httpsUpgradedHosts.delete(wcId)
      this.httpsFailedHosts.add(failedHost)
      if (!wc.isDestroyed()) void wc.loadURL(upgraded.originalHttpUrl).catch(() => {})
    })
    wc.on('did-finish-load', () => {
      this.httpsUpgradedHosts.delete(wcId)
    })
    wc.on('destroyed', () => {
      this.pageUrls.delete(wcId)
      this.httpsUpgradedHosts.delete(wcId)
    })
  }

  /** Hooks a session once for webRequest, permissions, adblock cosmetics, and proxy. */
  hookSession(ses: Session): void {
    if (this.sessions.has(ses)) return
    this.sessions.add(ses)
    this.adblock.add(ses)
    void ses.setProxy(buildProxyConfig(this.getSettings().proxy)).catch((err) => {
      console.error('[privacy] setProxy failed', err)
    })

    // 1. onBeforeRequest: HTTPS-First, click-tracker stripping, and AdBlock
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      const wcId = details.webContentsId
      if (
        (wcId !== undefined && this.ignoredWebContents.has(wcId)) ||
        (!details.url.startsWith('http://') && !details.url.startsWith('https://'))
      ) {
        callback({})
        return
      }
      const s = this.getSettings()

      if (details.resourceType === 'mainFrame') {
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
      const res = this.adblock.matchRequest(details, pageUrl)
      if (res.blocked) this.blockedRequests++
      if (res.redirectURL) {
        callback({ redirectURL: res.redirectURL })
      } else if (res.cancel) {
        callback({ cancel: true })
      } else {
        callback({})
      }
    })

    // 2. onBeforeSendHeaders: Global Privacy Control, 3P cookie blocking, cross-site Referer trimming
    ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
      if (details.webContentsId !== undefined && this.ignoredWebContents.has(details.webContentsId)) {
        callback({})
        return
      }
      const s = this.getSettings()
      const headers = details.requestHeaders
      let modified = false

      if (s.globalPrivacyControl) {
        headers['Sec-GPC'] = '1'
        headers['DNT'] = '1'
        modified = true
      }

      const pageUrl =
        (details.webContentsId !== undefined ? this.pageUrls.get(details.webContentsId) : '') ||
        details.referrer ||
        ''

      if (s.blockThirdPartyCookies && details.resourceType !== 'mainFrame' && isThirdPartyRequest(details.url, pageUrl)) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'cookie') {
            delete headers[key]
            modified = true
          }
        }
      }

      if (s.trimReferrer) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'referer') {
            const trimmed = trimCrossSiteReferer(headers[key], details.url)
            if (trimmed !== null) {
              headers[key] = trimmed
              modified = true
            }
          }
        }
      }

      callback(modified ? { requestHeaders: headers } : {})
    })

    // 3. onHeadersReceived: 3P Set-Cookie blocking + AdBlock CSP injection
    ses.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
      if (details.webContentsId !== undefined && this.ignoredWebContents.has(details.webContentsId)) {
        callback({})
        return
      }
      const s = this.getSettings()
      const responseHeaders = details.responseHeaders
      if (!responseHeaders) {
        callback({})
        return
      }

      let modified = false
      const pageUrl =
        (details.webContentsId !== undefined ? this.pageUrls.get(details.webContentsId) : '') ||
        details.referrer ||
        ''

      if (s.blockThirdPartyCookies && details.resourceType !== 'mainFrame' && isThirdPartyRequest(details.url, pageUrl)) {
        for (const key of Object.keys(responseHeaders)) {
          if (key.toLowerCase() === 'set-cookie') {
            delete responseHeaders[key]
            modified = true
          }
        }
      }

      const rawCsp = this.adblock.getCspDirectives(details, pageUrl)
      if (rawCsp) {
        const policies = rawCsp
          .split(';')
          .map((c) => c.trim())
          .filter(Boolean)
        for (const [name, values] of Object.entries(responseHeaders)) {
          if (name.toLowerCase() === 'content-security-policy') {
            policies.push(...values)
            delete responseHeaders[name]
          }
        }
        responseHeaders['content-security-policy'] = [policies.join(';')]
        modified = true
      }

      callback(modified ? { responseHeaders } : {})
    })

    // 4. Permission checks (synchronous query from navigator.permissions.query, etc.)
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
      const mapped = mapElectronPermission(permission, details?.mediaType ? [details.mediaType] : undefined)
      if (mapped === 'allow') return true
      if (mapped === 'deny') return false
      const s = this.getSettings()
      if (mapped.includes('notifications') && !s.allowNotifications) return false
      const origin = originOf(requestingOrigin)
      if (!origin) return false
      const saved = s.sitePermissions[origin]
      if (!saved) return false
      return mapped.every((k) => saved[k] === 'allow')
    })

    // 5. Permission requests (interactive prompt + persistence)
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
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

      const origin = originOf(details.requestingUrl || (!wc.isDestroyed() ? wc.getURL() : ''))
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
          defaultId: 0,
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
