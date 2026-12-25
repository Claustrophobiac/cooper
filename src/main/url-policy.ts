import { lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BrowserWindowConstructorOptions } from 'electron'

const MAX_UI_IMAGE_URL_LEN = 4096
const MAX_UI_DATA_IMAGE_LEN = 256 * 1024
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|x-icon|vnd\.microsoft\.icon|bmp|svg\+xml)(?:;[^,]*)?,/i

/**
 * Sanitizes untrusted favicon / media artwork URLs before storing or passing them
 * to Cooper's trusted UI renderer. Allows only `http:`, `https:`, and size-capped
 * `data:image/` URLs — blocking `file:`, Windows SMB/UNC shares, `javascript:`, `blob:`, etc.
 */
export function sanitizeUiImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed.length <= MAX_UI_DATA_IMAGE_LEN ? trimmed : null
  }
  if (trimmed.length > MAX_UI_IMAGE_URL_LEN) return null
  const parsed = URL.parse(trimmed)
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return null
  return parsed.href
}

/**
 * Returns true only when a `file://` URL requested by Cooper's own UI WebContents has an empty
 * host (no Windows UNC/SMB share) and resolves strictly inside Cooper's packaged renderer directory.
 */
export function isAllowedUiFileRequest(rawUrl: string, rendererDir: string): boolean {
  const parsed = URL.parse(rawUrl)
  if (!parsed || parsed.protocol !== 'file:' || parsed.hostname !== '') return false
  try {
    const targetPath = fileURLToPath(parsed)
    const realBase = realpathSync(rendererDir)
    let realTarget: string
    try {
      const st = lstatSync(targetPath)
      realTarget = st.isSymbolicLink() ? realpathSync(targetPath) : realpathSync(targetPath)
    } catch {
      realTarget = targetPath
    }
    const rel = relative(realBase, realTarget)
    return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel)
  } catch {
    return false
  }
}

/** Strict webPreferences applied to every popup window opened by web content. */
export const HARDENED_POPUP_WINDOW_OPTIONS: BrowserWindowConstructorOptions = {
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

/** Internal or dangerous browser schemes that web content must never navigate or pop open. */
const BLOCKED_SCHEMES = new Set([
  'file:',
  'chrome:',
  'chrome-untrusted:',
  'crx:',
  'devtools:',
  'view-source:',
  'javascript:',
  'data:',
  'filesystem:'
])

/** True only for syntactically valid `http:` or `https:` URLs. */
export function isHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw) return false
  const parsed = URL.parse(raw)
  return !!parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:')
}

/** True only for `blob:` URLs whose inner origin is `http:` or `https:` (never `blob:file:` or `blob:chrome-extension:`). */
export function isWebBlobUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.toLowerCase().startsWith('blob:')) return false
  return isHttpUrl(raw.slice(5))
}

/** External OS protocol schemes with known RCE/NTLM/abuse vectors that must never be handed off. */
const DANGEROUS_EXTERNAL_SCHEMES = new Set([
  'search-ms:',
  'search:',
  'ms-msdt:',
  'ms-appinstaller:',
  'ms-settings:',
  'ms-officecmd:',
  'ms-cxh:',
  'ms-cxh-full:',
  'ms-word:',
  'ms-excel:',
  'ms-powerpoint:',
  'ms-visio:',
  'ms-access:',
  'ms-project:',
  'ms-publisher:',
  'mhtml:',
  'vbscript:',
  'jscript:',
  'shell:',
  'hcp:',
  'disk:',
  'afp:',
  'smb:',
  'dav:',
  'davs:',
  'webdav:',
  'webdavs:',
  'rdp:',
  'cifs:',
  'nfs:',
  'ftp:',
  'sftp:',
  'rlogin:',
  'telnet:',
  'ws:',
  'wss:',
  'jar:',
  'netdoc:'
])

/**
 * True for external OS app protocol schemes (e.g. `zoommtg:`, `slack:`, `vscode:`, `tel:`, `msteams:`)
 * that should flow to Chromium's `openExternal` / `confirmExternal` prompt rather than being silently dropped.
 */
export function isExternalAppScheme(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw) return false
  const parsed = URL.parse(raw)
  if (!parsed) return false
  const proto = parsed.protocol
  if (
    proto === 'http:' ||
    proto === 'https:' ||
    proto === 'about:' ||
    proto === 'blob:' ||
    proto === 'chrome-extension:' ||
    BLOCKED_SCHEMES.has(proto) ||
    DANGEROUS_EXTERNAL_SCHEMES.has(proto)
  ) {
    return false
  }
  return /^[a-z][a-z0-9+.-]*:$/.test(proto)
}

/**
 * Scheme allowlist for `setWindowOpenHandler` on web pages and popups.
 * Denies `file:` (unless opener is already `file:`), `data:`, `javascript:`, `devtools:`,
 * `chrome:`, `view-source:`, `blob:file:`, and unauthorized `chrome-extension:` URLs.
 */
export function isAllowedWindowOpenUrl(
  raw: unknown,
  opts: {
    allowBlank?: boolean
    allowWebBlob?: boolean
    allowLocalFile?: boolean
    canOpenExtension?: (url: string) => boolean
  } = {}
): boolean {
  if (typeof raw !== 'string' || !raw) return false
  if (isHttpUrl(raw)) return true
  if (opts.allowBlank && raw === 'about:blank') return true
  if (opts.allowWebBlob && isWebBlobUrl(raw)) return true
  const parsed = URL.parse(raw)
  if (!parsed) return false
  if (parsed.protocol === 'chrome-extension:') {
    return Boolean(opts.canOpenExtension?.(raw))
  }
  if (parsed.protocol === 'file:') {
    return Boolean(opts.allowLocalFile)
  }
  return false
}

/**
 * Navigation guard for `will-navigate` and `will-redirect` on web pages and popups.
 * Blocks internal/dangerous schemes (`file:` from web pages, `chrome:`, `devtools:`,
 * `view-source:`, `javascript:`, `data:`, `blob:file:`, unauthorized `chrome-extension:`)
 * while allowing external OS app protocols through to Chromium's `openExternal` prompt.
 */
export function isAllowedPageNavigation(
  currentUrl: string,
  targetUrl: string,
  opts: { canOpenExtension?: (url: string) => boolean } = {}
): boolean {
  if (isHttpUrl(targetUrl) || targetUrl === 'about:blank' || isWebBlobUrl(targetUrl)) return true
  const target = URL.parse(targetUrl)
  if (!target) return false
  if (target.protocol === 'chrome-extension:') {
    return Boolean(opts.canOpenExtension?.(targetUrl))
  }
  if (target.protocol === 'file:') {
    return URL.parse(currentUrl)?.protocol === 'file:'
  }
  if (target.protocol === 'about:' || target.protocol === 'blob:' || BLOCKED_SCHEMES.has(target.protocol)) {
    return false
  }
  return isExternalAppScheme(targetUrl)
}
