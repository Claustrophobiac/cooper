import { describe, expect, it } from 'vitest'
import {
  InitiatorTracker,
  computeSecFetchSite,
  filterCookieHeader,
  isPotentiallyTrustworthyUrl,
  isSameOrigin,
  isSchemefulSameSite,
  schemefulSite
} from './link-initiator'

describe('schemefulSite & site comparison', () => {
  it('uses the Public Suffix List including multi-label and private suffixes', () => {
    expect(schemefulSite('https://sub.bank.example/a')).toBe('https://bank.example')
    expect(schemefulSite('https://a.b.co.uk/path')).toBe('https://b.co.uk')
    expect(schemefulSite('https://foo.github.io/app')).toBe('https://foo.github.io')
    expect(schemefulSite('https://a.foo.github.io/app')).toBe('https://foo.github.io')
    expect(schemefulSite('https://bar.github.io/app')).toBe('https://bar.github.io')
    expect(isSchemefulSameSite('https://foo.github.io/', 'https://bar.github.io/')).toBe(false)
    expect(isSchemefulSameSite('https://a.foo.github.io/', 'https://foo.github.io/')).toBe(true)
    expect(isSchemefulSameSite('https://a.b.co.uk/', 'https://c.b.co.uk/')).toBe(true)
    expect(isSchemefulSameSite('https://a.co.uk/', 'https://b.co.uk/')).toBe(false)
  })

  it('treats scheme as part of the site and ignores ports for same-site (but not same-origin)', () => {
    expect(isSchemefulSameSite('http://bank.example/', 'https://bank.example/')).toBe(false)
    expect(isSchemefulSameSite('https://bank.example:8443/', 'https://sub.bank.example:9443/')).toBe(true)
    expect(isSameOrigin('https://bank.example:8443/', 'https://bank.example:9443/')).toBe(false)
    expect(isSameOrigin('https://bank.example:8443/a', 'https://bank.example:8443/b')).toBe(true)
  })

  it('handles IPs, localhost, bare suffixes, blob URLs, and opaque schemes', () => {
    expect(schemefulSite('http://127.0.0.1:8080/a')).toBe('http://127.0.0.1')
    expect(schemefulSite('http://[::1]:8080/a')).toBe('http://[::1]')
    expect(schemefulSite('http://localhost:3000/')).toBe('http://localhost')
    expect(isSchemefulSameSite('http://127.0.0.1:3000/', 'http://localhost:3000/')).toBe(false)
    expect(isSchemefulSameSite('http://localhost:3000/', 'http://sub.localhost:3000/')).toBe(false)
    expect(schemefulSite('blob:https://sub.bank.example/1234')).toBe('https://bank.example')
    expect(isSchemefulSameSite('blob:https://sub.bank.example/1234', 'https://bank.example/')).toBe(true)
    expect(schemefulSite('file:///tmp/evil.html')).toBeNull()
    expect(schemefulSite('about:blank')).toBeNull()
    expect(schemefulSite('data:text/html,hi')).toBeNull()
    expect(isSchemefulSameSite('file:///tmp/a.html', 'https://bank.example/')).toBe(false)
  })

  it('identifies potentially trustworthy URLs for Sec-Fetch-Site emission', () => {
    expect(isPotentiallyTrustworthyUrl('https://bank.example/')).toBe(true)
    expect(isPotentiallyTrustworthyUrl('http://localhost:3000/')).toBe(true)
    expect(isPotentiallyTrustworthyUrl('http://app.localhost:3000/')).toBe(true)
    expect(isPotentiallyTrustworthyUrl('http://127.0.0.1:8080/')).toBe(true)
    expect(isPotentiallyTrustworthyUrl('http://[::1]:8080/')).toBe(true)
    expect(isPotentiallyTrustworthyUrl('http://bank.example/')).toBe(false)
    expect(isPotentiallyTrustworthyUrl('file:///tmp/a.html')).toBe(false)
  })
})

describe('computeSecFetchSite', () => {
  it('computes same-origin, same-site, cross-site across direct and redirected chains', () => {
    expect(computeSecFetchSite(['https://bank.example/a'], 'https://bank.example/b')).toBe('same-origin')
    expect(computeSecFetchSite(['https://sub.bank.example/a'], 'https://bank.example/b')).toBe('same-site')
    expect(computeSecFetchSite(['https://bank.example:8443/a'], 'https://bank.example:9443/b')).toBe('same-site')
    expect(computeSecFetchSite(['https://evil.example/a'], 'https://bank.example/b')).toBe('cross-site')
    expect(computeSecFetchSite(['http://bank.example/a'], 'https://bank.example/b')).toBe('cross-site')
    expect(computeSecFetchSite(['file:///tmp/evil.html'], 'https://bank.example/b')).toBe('cross-site')
    // Redirect chains downgrade monotonically
    expect(computeSecFetchSite(['https://bank.example/a', 'https://evil.example/r'], 'https://bank.example/b')).toBe('cross-site')
    expect(computeSecFetchSite(['https://evil.example/a', 'https://bank.example/r'], 'https://bank.example/b')).toBe('cross-site')
    expect(computeSecFetchSite(['https://bank.example/a', 'https://sub.bank.example/r'], 'https://bank.example/b')).toBe('same-site')
  })
})

describe('filterCookieHeader', () => {
  it('withholds only SameSite=Strict cookies even when another cookie shares the same name', () => {
    const header = 'dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL; none_c=N1'
    const cookies = [
      { name: 'dup', value: 'STRICT_VAL', sameSite: 'strict' },
      { name: 'strict_c', value: 'S1', sameSite: 'strict' },
      { name: 'lax_c', value: 'L1', sameSite: 'lax' },
      { name: 'dup', value: 'LAX_VAL', sameSite: 'lax' },
      { name: 'none_c', value: 'N1', sameSite: 'no_restriction' }
    ]
    expect(filterCookieHeader(header, cookies, { stripStrict: true, stripLax: false })).toBe(
      'lax_c=L1; dup=LAX_VAL; none_c=N1'
    )
  })

  it('handles duplicate name AND identical value across Strict and Lax paths via multiset counting', () => {
    const header = 'dup=SAME; dup=SAME; keep=1'
    const cookies = [
      { name: 'dup', value: 'SAME', sameSite: 'strict' },
      { name: 'dup', value: 'SAME', sameSite: 'lax' },
      { name: 'keep', value: '1', sameSite: 'lax' }
    ]
    expect(filterCookieHeader(header, cookies, { stripStrict: true, stripLax: false })).toBe('dup=SAME; keep=1')
  })

  it('preserves values containing "=" and returns null when all cookies are stripped', () => {
    const header = 'tok=abc==; strict_only=xyz=='
    const cookies = [
      { name: 'tok', value: 'abc==', sameSite: 'lax' },
      { name: 'strict_only', value: 'xyz==', sameSite: 'strict' }
    ]
    expect(filterCookieHeader(header, cookies, { stripStrict: true, stripLax: false })).toBe('tok=abc==')
    expect(filterCookieHeader(header, cookies, { stripStrict: true, stripLax: true })).toBeNull()
  })
})

describe('InitiatorTracker lifecycle', () => {
  it('applies to the first main-frame request and its redirects, then clears on finish', () => {
    const tracker = new InitiatorTracker()
    tracker.arm(10, 'https://evil.example/page', 'https://bank.example/redir')

    // First hop: evil -> bank/redir
    expect(tracker.onMainFrameRequest(10, 100, 'https://bank.example/redir', 'GET')).toEqual({
      initiatorUrl: 'https://evil.example/page',
      secFetchSite: 'cross-site',
      withholdStrict: true,
      withholdLax: false
    })

    // Redirect hop with SAME requestId: bank/redir -> bank/target
    expect(tracker.onMainFrameRequest(10, 100, 'https://bank.example/target', 'GET')).toEqual({
      initiatorUrl: 'https://evil.example/page',
      secFetchSite: 'cross-site',
      withholdStrict: true,
      withholdLax: false
    })

    // Request finishes -> record cleared so reloads are unaffected
    tracker.onRequestFinished(10, 100)
    expect(tracker.has(10)).toBe(false)
    expect(tracker.onMainFrameRequest(10, 101, 'https://bank.example/target', 'GET')).toBeNull()
  })

  it('clears automatically if a new requestId arrives before finish, and does not let stale finishes clear a newly armed record', () => {
    const tracker = new InitiatorTracker()
    tracker.arm(20, 'https://evil.example/', 'https://bank.example/a')

    // Stale completion of an older requestId must NOT wipe the newly armed record
    tracker.onRequestFinished(20, 50)
    tracker.onCommitted(20, 'https://older.example/')
    expect(tracker.has(20)).toBe(true)

    // Claimed by requestId 51
    expect(tracker.onMainFrameRequest(20, 51, 'https://bank.example/a')?.secFetchSite).toBe('cross-site')

    // A brand-new navigation (requestId 52) clears the old record and returns null
    expect(tracker.onMainFrameRequest(20, 52, 'https://bank.example/a')).toBeNull()
    expect(tracker.has(20)).toBe(false)
  })

  it('does not carry over to the next click when the page loaded without a network request', () => {
    const tracker = new InitiatorTracker()
    // Served by a service worker: the page commits but no request was ever seen.
    tracker.arm(40, 'https://a.example/', 'https://b.example/app')
    tracker.onCommitted(40, 'https://b.example/app')
    expect(tracker.has(40)).toBe(false)

    // Cancelled before a request: a later load elsewhere is someone else's navigation.
    tracker.arm(40, 'https://a.example/', 'https://b.example/app')
    expect(tracker.onMainFrameRequest(40, 1, 'https://a.example/settings')).toBeNull()
    expect(tracker.has(40)).toBe(false)
  })

  it('stays with its request when the URL is rewritten before headers are sent', () => {
    const tracker = new InitiatorTracker()
    tracker.arm(41, 'https://evil.example/', 'http://bank.example/?utm_source=x')
    expect(tracker.claim(41, 9, 'http://bank.example/?utm_source=x')).toBe(true)
    expect(tracker.onMainFrameRequest(41, 9, 'https://bank.example/')?.withholdStrict).toBe(true)
  })

  it('keeps Strict cookies on same-site links and app -> idp -> app redirects while reporting cross-site Sec-Fetch-Site', () => {
    const tracker = new InitiatorTracker()
    tracker.arm(30, 'https://sub.bank.example/page', 'https://bank.example/target')
    expect(tracker.onMainFrameRequest(30, 1, 'https://bank.example/target')).toEqual({
      initiatorUrl: 'https://sub.bank.example/page',
      secFetchSite: 'same-site',
      withholdStrict: false,
      withholdLax: false
    })

    // Redirect hop through another site back to bank.example
    expect(tracker.onMainFrameRequest(30, 1, 'https://idp.example/auth')).toEqual({
      initiatorUrl: 'https://sub.bank.example/page',
      secFetchSite: 'cross-site',
      withholdStrict: true,
      withholdLax: false
    })
    expect(tracker.onMainFrameRequest(30, 1, 'https://bank.example/callback')).toEqual({
      initiatorUrl: 'https://sub.bank.example/page',
      secFetchSite: 'cross-site',
      withholdStrict: false,
      withholdLax: false
    })
  })
})
