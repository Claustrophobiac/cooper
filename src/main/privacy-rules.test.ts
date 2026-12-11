import { describe, expect, it } from 'vitest'
import {
  buildProxyConfig,
  countCustomFilterRules,
  formatHistoryHtml,
  formatHistoryJson,
  hostMatchesAllowlist,
  isLocalOrPrivateHost,
  isThirdPartyRequest,
  normalizeDomainInput,
  registrableDomain,
  shouldUpgradeToHttps,
  stripTrackingParameters,
  trimCrossSiteReferer
} from './privacy-rules'
import { DEFAULT_PROXY } from '../shared/settings'

describe('normalizeDomainInput', () => {
  it('extracts clean hostnames from full URLs and strips www.', () => {
    expect(normalizeDomainInput('https://www.Example.COM/foo?bar=1')).toBe('example.com')
    expect(normalizeDomainInput('sub.example.co.uk/')).toBe('sub.example.co.uk')
    expect(normalizeDomainInput('  example.com.  ')).toBe('example.com')
  })

  it('rejects empty or invalid inputs', () => {
    expect(normalizeDomainInput('')).toBe('')
    expect(normalizeDomainInput('   ')).toBe('')
    expect(normalizeDomainInput('not a domain')).toBe('')
    expect(normalizeDomainInput('foo')).toBe('')
  })
})

describe('hostMatchesAllowlist', () => {
  it('matches exact domains and subdomains, never partial suffixes', () => {
    const list = ['example.com', 'news.ycombinator.com']
    expect(hostMatchesAllowlist('example.com', list)).toBe(true)
    expect(hostMatchesAllowlist('www.example.com', list)).toBe(true)
    expect(hostMatchesAllowlist('a.b.example.com', list)).toBe(true)
    expect(hostMatchesAllowlist('notexample.com', list)).toBe(false)
    expect(hostMatchesAllowlist('ycombinator.com', list)).toBe(false)
    expect(hostMatchesAllowlist('news.ycombinator.com', list)).toBe(true)
  })
})

describe('registrableDomain & isThirdPartyRequest', () => {
  it('recognizes same-site subdomains including multi-label TLDs', () => {
    expect(registrableDomain('cdn.example.com')).toBe('example.com')
    expect(registrableDomain('shop.bbc.co.uk')).toBe('bbc.co.uk')
    expect(isThirdPartyRequest('https://api.example.com/v1', 'https://www.example.com/home')).toBe(false)
    expect(isThirdPartyRequest('https://static.bbc.co.uk/a.js', 'https://www.bbc.co.uk/news')).toBe(false)
    expect(isThirdPartyRequest('https://tracker.doubleclick.net/px', 'https://www.bbc.co.uk/news')).toBe(true)
  })
})

describe('stripTrackingParameters', () => {
  it('removes click trackers while preserving functional params and hash', () => {
    const res = stripTrackingParameters(
      'https://example.com/article?id=42&utm_source=newsletter&fbclid=abc123&gclid=xyz#top'
    )
    expect(res.removed).toBe(3)
    expect(res.url).toBe('https://example.com/article?id=42#top')
  })

  it('strips YouTube share si param but keeps si on unrelated sites', () => {
    expect(stripTrackingParameters('https://youtu.be/dQw4w9WgXcQ?si=track123&t=10')).toEqual({
      url: 'https://youtu.be/dQw4w9WgXcQ?t=10',
      removed: 1
    })
    expect(stripTrackingParameters('https://accounts.example.com/login?si=session123')).toEqual({
      url: 'https://accounts.example.com/login?si=session123',
      removed: 0
    })
  })

  it('leaves clean URLs and non-http URLs untouched', () => {
    expect(stripTrackingParameters('https://example.com/page?q=cooper')).toEqual({
      url: 'https://example.com/page?q=cooper',
      removed: 0
    })
    expect(stripTrackingParameters('chrome-extension://abc/page.html?utm_source=1')).toEqual({
      url: 'chrome-extension://abc/page.html?utm_source=1',
      removed: 0
    })
  })
})

describe('shouldUpgradeToHttps', () => {
  it('upgrades public http URLs and skips local/private/failed hosts', () => {
    const failed = new Set(['legacy.example.org'])
    expect(shouldUpgradeToHttps('http://example.com/foo', failed)).toBe('https://example.com/foo')
    expect(shouldUpgradeToHttps('http://example.com:80/foo', failed)).toBe('https://example.com/foo')
    expect(shouldUpgradeToHttps('https://example.com/foo', failed)).toBeNull()
    expect(shouldUpgradeToHttps('http://localhost:3000/', failed)).toBeNull()
    expect(shouldUpgradeToHttps('http://192.168.1.1/admin', failed)).toBeNull()
    expect(shouldUpgradeToHttps('http://127.0.0.1:8080/', failed)).toBeNull()
    expect(shouldUpgradeToHttps('http://printer.local/', failed)).toBeNull()
    expect(shouldUpgradeToHttps('http://legacy.example.org/', failed)).toBeNull()
    expect(isLocalOrPrivateHost('172.20.0.5')).toBe(true)
    expect(isLocalOrPrivateHost('8.8.8.8')).toBe(false)
  })
})

describe('trimCrossSiteReferer', () => {
  it('trims path/query on cross-site requests and leaves same-site untouched', () => {
    expect(trimCrossSiteReferer('https://blog.example.com/secret-post?draft=1', 'https://other.org/page')).toBe(
      'https://blog.example.com/'
    )
    expect(trimCrossSiteReferer('https://blog.example.com/secret-post', 'https://www.example.com/next')).toBeNull()
    expect(trimCrossSiteReferer('https://blog.example.com/', 'https://other.org/page')).toBeNull()
  })
})

describe('countCustomFilterRules & buildProxyConfig', () => {
  it('counts only active rules', () => {
    const text = '! comment\n\n[Adblock Plus 2.0]\n||ads.example.com^\nexample.com##.banner\n'
    expect(countCustomFilterRules(text)).toBe(2)
  })

  it('builds system, direct, manual, and pac proxy configs', () => {
    expect(buildProxyConfig(DEFAULT_PROXY)).toEqual({ mode: 'system' })
    expect(buildProxyConfig({ ...DEFAULT_PROXY, mode: 'direct' })).toEqual({ mode: 'direct' })
    expect(
      buildProxyConfig({
        mode: 'manual',
        protocol: 'socks5',
        host: '127.0.0.1',
        port: '1080',
        bypass: 'localhost, 127.0.0.1',
        pacUrl: ''
      })
    ).toEqual({
      mode: 'fixed_servers',
      proxyRules: 'socks5://127.0.0.1:1080',
      proxyBypassRules: 'localhost,127.0.0.1'
    })
    expect(buildProxyConfig({ ...DEFAULT_PROXY, mode: 'pac', pacUrl: 'https://corp.test/proxy.pac' })).toEqual({
      mode: 'pac_script',
      pacScript: 'https://corp.test/proxy.pac'
    })
  })
})

describe('history export formatters', () => {
  const spaces = [{ id: 's1', name: 'Personal', icon: '', hue: 110, vivid: 1, isolated: false, currentTrailId: null, order: 0, createdAt: 1 }]
  const trails = [
    {
      id: 't1',
      spaceId: 's1',
      sectionId: null,
      folderId: null,
      title: 'Tea Research',
      customTitle: false,
      collapsed: false,
      currentNodeId: 'n1',
      createdAt: 1700000000000,
      lastUsedAt: 1700000005000,
      order: 0
    }
  ]
  const nodes = [
    {
      id: 'n1',
      trailId: 't1',
      parentId: null,
      url: 'https://en.wikipedia.org/wiki/Matcha',
      title: 'Matcha & Tea',
      favicon: null,
      scrollY: 0,
      createdAt: 1700000000000,
      lastVisitedAt: 1700000005000
    }
  ]

  it('formats Netscape HTML bookmarks safely', () => {
    const html = formatHistoryHtml(spaces, trails, nodes)
    expect(html).toContain('NETSCAPE-Bookmark-file-1')
    expect(html).toContain('Matcha &amp; Tea')
    expect(html).toContain('https://en.wikipedia.org/wiki/Matcha')
  })

  it('formats structured JSON', () => {
    const parsed = JSON.parse(formatHistoryJson(spaces, trails, nodes))
    expect(parsed.browser).toBe('Cooper')
    expect(parsed.profiles[0].trails[0].pages[0].url).toBe('https://en.wikipedia.org/wiki/Matcha')
  })
})
