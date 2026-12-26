import { net, type Session } from 'electron'
import { isAuthUrl } from './detour'
import { isSchemefulSameSite } from './link-initiator'
import { sanitizeUiImageUrl } from './url-policy'

/**
 * Background-opened pages (middle-click, ⌘-click) stay unloaded until opened,
 * so their row would only have the URL. Peeking fetches just the top of the
 * page to read its title and icon, without loading or running it.
 */

// Some sites (YouTube) put ~900KB of inline script before <title>.
const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 8000

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decode(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return n <= 0x10ffff ? String.fromCodePoint(n) : m // Past Unicode's end it would throw.
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null
}

/** The title and icon URL from the start of an HTML document. */
export function parseHead(html: string, pageUrl: string): { title: string; icon: string | null } {
  let title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  if (!title) {
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
      if (/^(og|twitter):title$/i.test(attr(tag, 'property') ?? attr(tag, 'name') ?? '')) {
        title = decode(attr(tag, 'content') ?? '')
        if (title) break
      }
    }
  }

  let icon: string | null = null
  let fallbackIcon: string | null = null
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/)
    const href = attr(tag, 'href')
    if (!href) continue
    if (rel.includes('icon')) {
      icon = href
      break
    }
    if (rel.includes('apple-touch-icon')) fallbackIcon ??= href
  }
  let resolved: string | null = null
  try {
    resolved = sanitizeUiImageUrl(new URL(decode(icon ?? fallbackIcon ?? '/favicon.ico'), pageUrl).href)
  } catch {
    /* bad URL */
  }
  return { title, icon: resolved }
}

const MAX_REDIRECTS = 5

interface Reply {
  url: string
  ok: boolean
  type: string
  body: AsyncIterable<Uint8Array>
}

/** One request, giving back either the reply or the address it redirects to. */
function request(session: Session, url: string, cookies: boolean, signal: AbortSignal): Promise<Reply | string> {
  return new Promise((resolve, reject) => {
    const req = net.request({ session, url, redirect: 'manual', credentials: cookies ? 'include' : 'omit' })
    signal.addEventListener('abort', () => req.abort(), { once: true })
    req.setHeader('Accept', 'text/html')
    // Not following a redirect cancels the request, which then also emits an error.
    req.on('redirect', (_status, _method, next) => resolve(next))
    req.on('error', reject)
    req.on('abort', () => reject(new Error('aborted')))
    req.on('response', (res) => {
      const type = res.headers['content-type']
      resolve({
        url,
        ok: res.statusCode >= 200 && res.statusCode < 300,
        type: String(type ?? ''),
        body: res as unknown as AsyncIterable<Uint8Array>
      })
    })
    req.end()
  })
}

/**
 * Loads a background link opened from `initiatorUrl`. Each hop sends cookies only on that
 * page's own site, so a cross-site link or redirect never carries `SameSite=Strict` ones.
 */
async function openLink(session: Session, url: string, initiatorUrl: string, signal: AbortSignal): Promise<Reply | null> {
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const cookies = isSchemefulSameSite(initiatorUrl, current)
    const reply = await request(session, current, cookies, signal)
    if (typeof reply === 'string') {
      const next = URL.parse(reply, current)
      if (!next || !/^https?:$/.test(next.protocol)) return null
      current = next.href
      continue
    }
    // Without cookies a private page answers with its sign-in form: not the link's title.
    return !cookies && isAuthUrl(current) && !isAuthUrl(url) ? null : reply
  }
  return null
}

/** Fetches the start of a page and parses its head. Pass the page a link was opened from as `initiatorUrl`. */
export async function peekPage(
  session: Session,
  url: string,
  initiatorUrl?: string
): Promise<{ title: string; icon: string | null } | null> {
  if (!/^https?:/i.test(url)) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    let reply: Reply | null
    if (initiatorUrl) {
      reply = await openLink(session, url, initiatorUrl, ctrl.signal)
    } else {
      const res = await session.fetch(url, { signal: ctrl.signal, headers: { Accept: 'text/html' } })
      reply = res.body && {
        url: res.url || url,
        ok: res.ok,
        type: res.headers.get('content-type') ?? '',
        body: res.body as unknown as AsyncIterable<Uint8Array>
      }
    }
    if (!reply?.ok || !/html/i.test(reply.type)) return null
    const decoder = new TextDecoder()
    let html = ''
    let size = 0
    for await (const value of reply.body) {
      const prevLen = html.length
      html += decoder.decode(value, { stream: true })
      size += value.length
      // Stop once the title is in, or the head is over. (Look slightly before
      // prevLen so a tag straddling two chunks is still matched.)
      const tail = html.slice(Math.max(0, prevLen - 16))
      if (size >= MAX_BYTES || /<\/title>|<\/head>|<body/i.test(tail)) break
    }
    html += decoder.decode()
    return parseHead(html, reply.url)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    ctrl.abort()
  }
}
