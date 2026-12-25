import { safeDisplayHost } from '../shared/url'
import { unwrapBlobUrl } from './link-initiator'

const TITLE_UNSAFE_RE = /[\x00-\x1F\x7F-\x9F\u061C\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g
const MAX_PAGE_TITLE_LEN = 180
const MAX_HOST_LEN = 40

/** Shortens a long host from the front: its end names the real site. */
function shortHost(host: string): string {
  return host.length <= MAX_HOST_LEN ? host : `…${host.slice(1 - MAX_HOST_LEN)}`
}

/**
 * Strips control, BiDi override/isolate, and zero-width characters from an untrusted
 * page title and collapses whitespace for safe display in native window chrome.
 */
export function sanitizeWindowTitle(raw: string): string {
  const cleaned = String(raw ?? '')
    .replace(TITLE_UNSAFE_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length <= MAX_PAGE_TITLE_LEN) return cleaned
  return `${cleaned.slice(0, MAX_PAGE_TITLE_LEN - 1).trimEnd()}…`
}

/**
 * Returns the real punycode-safe display host for a native popup window.
 * `about:blank` (or empty initial URL) shows the opener's host when known, else `about:blank`.
 */
export function popupDisplayHost(currentUrl: string, openerUrl?: string): string {
  const trimmed = String(currentUrl ?? '').trim()
  const isBlank = !trimmed || /^about:blank(?:[?#].*)?$/i.test(trimmed)
  if (!isBlank) {
    const host = safeDisplayHost(unwrapBlobUrl(trimmed))
    if (host) return host
    if (/^file:/i.test(trimmed)) return 'Local file'
  }
  const openerHost = openerUrl ? safeDisplayHost(unwrapBlobUrl(openerUrl)) : ''
  return openerHost || 'about:blank'
}

/**
 * Formats a native popup window title so it always starts with the real host of the
 * current page (e.g. `accounts.example.com — Sign in`) and cannot be spoofed by `<title>`.
 */
export function formatPopupWindowTitle(opts: {
  url: string
  pageTitle?: string
  openerUrl?: string
}): string {
  const host = shortHost(popupDisplayHost(opts.url, opts.openerUrl))
  const title = sanitizeWindowTitle(opts.pageTitle ?? '')
  if (!title) return host
  const lower = title.toLowerCase()
  if (lower === host.toLowerCase() || lower === 'about:blank') return host
  return `${host} — ${title}`
}

/**
 * Resolves the trusted display host for the HTML fullscreen notice: prefers the
 * requesting frame's host when determinable, otherwise falls back to the top page's host.
 */
export function fullscreenNoticeHost(requestingFrameUrl: string | undefined, topPageUrl: string): string {
  if (requestingFrameUrl) {
    const reqHost = safeDisplayHost(unwrapBlobUrl(requestingFrameUrl))
    if (reqHost) return reqHost
  }
  const topHost = safeDisplayHost(unwrapBlobUrl(topPageUrl))
  if (topHost) return topHost
  if (/^file:/i.test(topPageUrl.trim())) return 'This file'
  return 'This page'
}
