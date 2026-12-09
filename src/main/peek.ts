import type { Session } from 'electron'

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
        return Number.isFinite(n) ? String.fromCodePoint(n) : m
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
    resolved = new URL(decode(icon ?? fallbackIcon ?? '/favicon.ico'), pageUrl).href
  } catch {
    /* bad URL */
  }
  return { title, icon: resolved }
}

/** Fetches the start of a page (with that session's cookies) and parses its head. */
export async function peekPage(session: Session, url: string): Promise<{ title: string; icon: string | null } | null> {
  if (!/^https?:/i.test(url)) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await session.fetch(url, { signal: ctrl.signal, headers: { Accept: 'text/html' } })
    if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? '') || !res.body) return null
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
      // Stop once the title is in, or the head is over. (A tag can straddle
      // two chunks, so look at the seam too.)
      const tail = new TextDecoder().decode(Buffer.concat(chunks.slice(-2)))
      if (/<\/title>|<\/head>|<body/i.test(tail)) break
    }
    void reader.cancel().catch(() => {})
    return parseHead(new TextDecoder().decode(Buffer.concat(chunks)), res.url || url)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
