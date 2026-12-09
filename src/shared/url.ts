const SEARCH = 'https://www.google.com/search?q='

/** Turns what someone typed into a URL: an address, or a search. */
export function resolveInput(raw: string, searchUrl = SEARCH): string {
  const input = raw.trim()
  if (!input) return ''
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^(about|data|file):/i.test(input)) return input
  if (/^localhost(:\d+)?(\/|$)/i.test(input)) return `http://${input}`
  if (!/\s/.test(input) && /^[^/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(input)) return `https://${input}`
  return searchUrl + encodeURIComponent(input)
}

/** A short site label for the sidebar: "en.wikipedia.org" → "wikipedia.org". */
export function siteLabel(url: string): string {
  try {
    const { hostname } = new URL(url)
    return hostname.replace(/^(www|en|m)\./, '')
  } catch {
    return ''
  }
}
