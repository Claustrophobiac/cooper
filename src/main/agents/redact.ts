// Keeps secrets out of what agents read from pages.
import { isSensitiveParam } from './devtools'

const HIDDEN = '[redacted]'

/** Hides sign-in codes and tokens in a web address and keeps the rest. */
export function redactUrl(raw: string): string {
  let url: URL
  try { url = new URL(raw) } catch { return raw }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return raw
  let changed = !!(url.username || url.password)
  url.username = ''
  url.password = ''
  for (const key of new Set(url.searchParams.keys())) {
    if (!isSensitiveParam(key)) continue
    url.searchParams.set(key, HIDDEN)
    changed = true
  }
  // OAuth returns tokens in the fragment, sometimes behind a client-side route.
  const inFragment = [...url.hash.matchAll(/[#?&]([^=&?#]+)=/g)].some(([, key]) => isSensitiveParam(key))
  if (inFragment) url.hash = ''
  return changed || inFragment ? url.toString() : raw
}

/** The address of a personal page, without anything it carries in its query or fragment. */
export function pageAddress(raw: string): string {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin + url.pathname : ''
  } catch { return '' }
}

function isCardNumber(digits: string): boolean {
  if (!/^[2-6]\d{12,18}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i])
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2
    sum += n
  }
  return sum % 10 === 0
}

export function redactCards(text: string): string {
  return text.replace(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, match => isCardNumber(match.replace(/\D/g, '')) ? '[card number]' : match)
}

/** Cleans every string in a page result. Addresses change only when `links` is set. */
export function redactPage<T>(value: T, links: boolean): T {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value) && !/\s/.test(value)) return (links ? redactUrl(value) : value) as T
    return redactCards(value) as T
  }
  if (Array.isArray(value)) return value.map(item => redactPage(item, links)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactPage(item, links)])) as T
  }
  return value
}
