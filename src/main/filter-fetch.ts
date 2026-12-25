import { adsAndTrackingLists } from '@ghostery/adblocker'
import { createHash } from 'node:crypto'

// Use the publisher's live feed for time-sensitive fixes, without also loading
// Ghostery's older snapshot of the same rules.
export const QUICK_FIXES_URL =
  'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt'

export const FILTER_LIST_URLS = adsAndTrackingLists.filter((url) => !url.endsWith('/quick-fixes.txt'))

// Pinned to the exact immutable commit shipped with @ghostery/adblocker@2.20.3
// and verified by SHA-256 so unverified remote JS scriptlets can never execute.
export const PINNED_RESOURCES_URL =
  'https://raw.githubusercontent.com/ghostery/adblocker/6f0610bf5eec1f31c4975ce0e707cdf47023e5b5/packages/adblocker/assets/ublock-origin/resources.json'

export const PINNED_RESOURCES_SHA256 =
  '5ce0ce483f0e5514308ccb0240960a9dd7bfeab417debeef96960dce2c95f690'

export type FilterFetch = (url: string, init?: RequestInit) => Promise<Response>

export interface FilterPayload {
  fixes: string
  lists?: string[]
  resources?: string
}

export function validateFilterListText(text: string): string {
  if (!/^(?:!|\[Adblock)/.test(text) || !/^[^!\s\[]/m.test(text)) {
    throw new Error('Invalid filter list')
  }
  return text
}

/** Verifies SHA-256 integrity and basic structure of the pinned scriptlet resources bundle. */
export function verifyFilterResources(text: string, expectedSha256 = PINNED_RESOURCES_SHA256): string {
  const actual = createHash('sha256').update(text, 'utf8').digest('hex')
  if (actual !== expectedSha256) {
    throw new Error('Filter resources integrity check failed')
  }
  const parsed = JSON.parse(text) as { scriptlets?: unknown }
  if (!Array.isArray(parsed.scriptlets) || parsed.scriptlets.length === 0) {
    throw new Error('Missing filter resources')
  }
  return text
}

export async function fetchFilterText(
  fetchFn: FilterFetch,
  url: string,
  signal: AbortSignal
): Promise<string> {
  const response = await fetchFn(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store'
  })
  if (!response.ok) throw new Error(`Filter download failed (${response.status})`)
  return response.text()
}

/**
 * Downloads filter lists and pinned scriptlet resources through the supplied
 * proxy-aware fetch implementation (Electron `net.fetch` at runtime).
 */
export async function fetchFilterPayload(
  fetchFn: FilterFetch,
  opts: { full: boolean; hasBase: boolean; signal: AbortSignal }
): Promise<FilterPayload> {
  const needFull = opts.full || !opts.hasBase
  if (!needFull) {
    const fixes = validateFilterListText(await fetchFilterText(fetchFn, QUICK_FIXES_URL, opts.signal))
    return { fixes }
  }
  const [fixesRaw, resourcesRaw, ...listsRaw] = await Promise.all([
    fetchFilterText(fetchFn, QUICK_FIXES_URL, opts.signal),
    fetchFilterText(fetchFn, PINNED_RESOURCES_URL, opts.signal),
    ...FILTER_LIST_URLS.map((url) => fetchFilterText(fetchFn, url, opts.signal))
  ])
  return {
    fixes: validateFilterListText(fixesRaw),
    resources: verifyFilterResources(resourcesRaw),
    lists: listsRaw.map(validateFilterListText)
  }
}
