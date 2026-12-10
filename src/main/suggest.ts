import type { SearchEngineId } from '../shared/settings'

/** Each engine's public autocomplete endpoint; Kagi has none. */
const ENDPOINTS: Partial<Record<SearchEngineId, (q: string) => string>> = {
  google: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${q}`,
  duckduckgo: (q) => `https://duckduckgo.com/ac/?type=list&q=${q}`,
  bing: (q) => `https://api.bing.com/osjson.aspx?query=${q}`,
  brave: (q) => `https://search.brave.com/api/suggest?q=${q}`,
  ecosia: (q) => `https://ac.ecosia.org/autocomplete?type=list&q=${q}`
}

/** OpenSearch suggestions: `[query, [s1, s2, …]]`. */
export function parseSuggestions(body: unknown): string[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return []
  return body[1].filter((s): s is string => typeof s === 'string')
}

export async function searchSuggestions(
  engine: SearchEngineId,
  query: string,
  fetcher: (url: string, init: RequestInit) => Promise<Response>
): Promise<string[]> {
  const q = query.trim()
  const url = ENDPOINTS[engine]?.(encodeURIComponent(q))
  if (!q || !url) return []
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(1500) })
    if (!res.ok) return []
    return parseSuggestions(await res.json())
      .filter((s) => s.toLowerCase() !== q.toLowerCase())
      .slice(0, 4)
  } catch {
    return []
  }
}
