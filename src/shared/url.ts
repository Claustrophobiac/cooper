import type { MailtoHandlerId, SiteShortcut } from './settings'

const SEARCH = 'https://www.google.com/search?q='

/** Matches a site shortcut prefix like "yt cats" → { shortcut, query }. */
export function matchSiteShortcut(
  raw: string,
  shortcuts: readonly SiteShortcut[] = []
): { shortcut: SiteShortcut; query: string } | null {
  const input = raw.trim()
  const m = /^([^\s]+)\s+(.+)$/.exec(input)
  if (!m) return null
  const kw = m[1].toLowerCase()
  const shortcut = shortcuts.find((s) => s.keyword.toLowerCase() === kw)
  return shortcut ? { shortcut, query: m[2].trim() } : null
}

/** Turns what someone typed into a URL: a shortcut search, an address, or a search. */
export function resolveInput(raw: string, searchUrl = SEARCH, shortcuts: readonly SiteShortcut[] = []): string {
  const input = raw.trim()
  if (!input) return ''
  const hit = matchSiteShortcut(input, shortcuts)
  if (hit) {
    const q = encodeURIComponent(hit.query)
    return hit.shortcut.url.includes('%s') ? hit.shortcut.url.replaceAll('%s', q) : hit.shortcut.url + q
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^(about|data|file):/i.test(input)) return input
  if (/^localhost(:\d+)?(\/|$)/i.test(input)) return `http://${input}`
  if (!/\s/.test(input) && /^[^/]+\.[a-z]{2,}(\/|:|$)/i.test(input)) return `https://${input}`
  return searchUrl + encodeURIComponent(input)
}

const DISPLAY_CONTROL_RE = /[\x00-\x1F\x7F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

/**
 * Returns an unambiguous, IDN/Punycode-safe hostname for security UI (sidebar,
 * permission prompts, TLS warnings). Lookalike non-ASCII domains (e.g. Cyrillic
 * `аpple.com`) canonicalize to Punycode (`xn--pple-43d.com`) and BiDi/control
 * characters are stripped.
 */
export function safeDisplayHost(rawUrlOrHost: string): string {
  const cleaned = String(rawUrlOrHost ?? '').replace(DISPLAY_CONTROL_RE, '').trim()
  if (!cleaned) return ''
  try {
    const u = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned) ? new URL(cleaned) : new URL(`https://${cleaned}`)
    return u.hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** A short site label for the sidebar: "en.wikipedia.org" → "wikipedia.org". */
export function siteLabel(url: string): string {
  return safeDisplayHost(url).replace(/^(www|en|m)\./, '')
}

/**
 * Turns a `mailto:` URL into a webmail compose URL for the chosen handler,
 * or returns `null` when it should be handed off to the system mail app.
 */
export function resolveMailto(raw: string, handler: MailtoHandlerId): string | null {
  if (handler === 'system' || !/^mailto:/i.test(raw)) return null
  const withoutScheme = raw.replace(/^mailto:/i, '')
  const qIdx = withoutScheme.indexOf('?')
  const rawTo = qIdx >= 0 ? withoutScheme.slice(0, qIdx) : withoutScheme
  const query = qIdx >= 0 ? withoutScheme.slice(qIdx + 1) : ''
  const decode = (v: string) => {
    try {
      return decodeURIComponent(v)
    } catch {
      return v
    }
  }
  const params = new URLSearchParams(query)
  const get = (k: string) => {
    for (const [key, val] of params.entries()) if (key.toLowerCase() === k) return val
    return ''
  }
  const to = [decode(rawTo), get('to')].filter(Boolean).join(',')
  const subject = get('subject')
  const body = get('body')
  const cc = get('cc')
  const bcc = get('bcc')

  const build = (base: string, entries: [string, string][]) => {
    const u = new URL(base)
    for (const [k, v] of entries) if (v) u.searchParams.set(k, v)
    return u.toString()
  }

  switch (handler) {
    case 'gmail':
      return build('https://mail.google.com/mail/?view=cm&fs=1', [
        ['to', to],
        ['su', subject],
        ['body', body],
        ['cc', cc],
        ['bcc', bcc]
      ])
    case 'fastmail':
      return build('https://app.fastmail.com/mail/compose', [
        ['to', to],
        ['subject', subject],
        ['body', body],
        ['cc', cc],
        ['bcc', bcc]
      ])
    case 'outlook':
      return build('https://outlook.live.com/mail/0/deeplink/compose', [
        ['to', to],
        ['subject', subject],
        ['body', body],
        ['cc', cc],
        ['bcc', bcc]
      ])
    case 'proton':
      return build('https://mail.proton.me/u/0/compose', [
        ['to', to],
        ['subject', subject],
        ['body', body],
        ['cc', cc],
        ['bcc', bcc]
      ])
    case 'hey':
      return build('https://app.hey.com/messages/new', [
        ['to', to],
        ['subject', subject],
        ['body', body]
      ])
  }
}

/**
 * Extracts http/https URLs passed on the command line (used on Windows/Linux
 * when Cooper is launched or invoked via `second-instance` from another app).
 */
export function extractExternalUrls(argv: readonly string[]): string[] {
  const urls: string[] = []
  for (let i = 1; i < argv.length; i++) {
    const raw = argv[i]?.trim()
    if (!raw || raw.startsWith('-')) continue
    if (!/^https?:\/\//i.test(raw)) continue
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        urls.push(parsed.toString())
      }
    } catch {
      // Ignore malformed arguments.
    }
  }
  return urls
}
