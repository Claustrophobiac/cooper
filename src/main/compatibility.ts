export type Exception = 'ads' | 'cookies' | 'referrer'

export function siteOrigin(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin
  } catch { /* Non-web pages have no exceptions. */ }
  return ''
}

// One instance per live page. Keep the origin and counters, never paths or header values.
export class PageCompatibility {
  origin = ''
  exceptions = new Set<Exception>()
  blocked = 0
  cookies = 0
  referrers = 0
  auth = 0
  failures = 0
  result = ''
  private requestId?: number

  begin(url: string, id?: number): void {
    const origin = siteOrigin(url)
    if (origin !== this.origin || !origin) this.exceptions.clear()
    this.origin = origin
    this.requestId = id
    this.blocked = this.cookies = this.referrers = this.auth = this.failures = 0
    this.result = ''
  }

  finish(d: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails): void {
    if (!('statusCode' in d)) {
      if (d.error === 'net::ERR_ABORTED' || d.error === 'net::ERR_BLOCKED_BY_CLIENT') return
      if (d.resourceType !== 'mainFrame') this.failures++
      else if (d.id === this.requestId) this.result = d.error
      return
    }
    if (d.statusCode === 401 || d.statusCode === 407) this.auth++
    if (d.resourceType !== 'mainFrame' || d.id !== this.requestId) return
    const challenge = Object.entries(d.responseHeaders ?? {}).some(([key, values]) =>
      key.toLowerCase() === 'cf-mitigated' && values.includes('challenge'))
    const reason = challenge ? 'Verification required'
      : d.statusCode === 403 ? 'Access denied'
      : d.statusCode === 429 ? 'Too many requests'
      : d.statusCode === 401 || d.statusCode === 407 ? 'Authentication required'
      : ''
    this.result = [`HTTP ${d.statusCode}`, reason].filter(Boolean).join(' · ')
  }

  report(title: string): string {
    const unsupported = /unsupported browser|browser (?:is )?not supported|incompatible browser/i.test(title)
    return [
      this.result || 'No completed page request recorded',
      unsupported ? 'The page title reports an unsupported browser.'
        : /hata sayfas[ıi]|error page|access denied|erişim engellendi/i.test(title)
          ? 'The site appears to be showing an error page.'
          : /just a moment|verify you are human|security verification/i.test(title)
            ? 'The site may be asking for verification.' : '',
      `Requests blocked by Cooper: ${this.blocked}`,
      `Cookie headers removed: ${this.cookies}`,
      `Referrers trimmed: ${this.referrers}`,
      `Authentication responses (401 or 407): ${this.auth}`,
      `Resource network errors: ${this.failures}`
    ].filter(Boolean).join('\n')
  }
}
