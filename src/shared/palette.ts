import type { SiteShortcut } from './settings'
import type { PathWithNodes } from './types'
import { matchSiteShortcut } from './url'

export type PaletteTask =
  | { type: 'create'; kind: 'section' | 'folder'; name: string; icon?: string; sectionId?: string; pathId?: string }
  | { type: 'branch'; id: string; input: string }
  | { type: 'window'; input: string }
  | { type: 'reveal' | 'duplicate' | 'keep' | 'fold' | 'path' | 'activate-extension'; id: string }
  | { type: 'copy'; links: string[]; markdown?: string }
  | { type: 'toast'; label: string }
  | { type: 'mute'; host: string; muted: boolean }
  | { type: 'clipboard' | 'searchClipboard' | 'fullscreen' | 'unloadOthers' }

export function parseQuery(raw: string, shortcuts: SiteShortcut[]) {
  const text = raw.trim()
  const shortcut = matchSiteShortcut(text, shortcuts)
  const address =
    !shortcut &&
    (/^(?:[a-z][a-z0-9+.-]*:\/\/|(?:about|data|file):|localhost(?::\d+)?(?:\/|$))/i.test(text) ||
      (!/\s/.test(text) && /^[^/]+\.[a-z]{2,}(\/|:|$)/i.test(text)))
  const prefix = !address && !shortcut && /^[>@#/]/.test(text) ? text[0] : ''
  const query = text.slice(prefix.length).trim()
  const create =
    !shortcut &&
    (!prefix || prefix === '>') &&
    /^(?:new|create)\s+(space|workspace|folder|tab|path|branch)\s+(.+)$/i.exec(query)
  return { text, shortcut, address, prefix, query, create }
}

// Bounded edit distance for individual words, including adjacent transpositions.
function near(a: string, b: string) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false
  if (a.length > b.length) [a, b] = [b, a]
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

export function matchScore(query: string, name: string, aliases = ''): number {
  const q = query.toLowerCase()
  if (!q) return 1
  const label = name.toLowerCase().replace(/…$/, '')
  const terms = [label, ...aliases.toLowerCase().split('|')]
  if (label === q) return 110
  if (terms.includes(q)) return 103
  if (label.startsWith(q)) return 84
  if (terms.some((t) => t.startsWith(q))) return 74
  if (label.includes(q)) return 68
  const words = terms.join(' ').split(/\s+/)
  const parts = q.split(/\s+/)
  if (parts.every((p) => words.some((w) => w.startsWith(p)))) return 64
  if (parts.every((p) => words.some((w) => w.includes(p) || near(p, w)))) return 48
  if (
    q.length >= 4 &&
    q.length <= 10 &&
    terms.some((t) => {
      let i = 0
      for (const c of t) if (c === q[i] && ++i === q.length) return true
      return false
    })
  )
    return 30
  return 0
}

export function duplicates(paths: PathWithNodes[], active: string | null) {
  const seen = new Set<string>()
  return paths
    .flatMap((p) => p.nodes)
    .sort((a, b) => Number(b.id === active) - Number(a.id === active) || b.lastVisitedAt - a.lastVisitedAt)
    .filter((n) => {
      if (!/^https?:\/\//i.test(n.url)) return false
      if (seen.has(n.url)) return true
      seen.add(n.url)
      return false
    })
}
