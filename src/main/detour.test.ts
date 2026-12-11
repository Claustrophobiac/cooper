import { describe, expect, it } from 'vitest'
import { decideInPageNavigation, decideNavigation, isAuthUrl, siteOf, type NavDecision } from './detour'

/** Runs a sequence of navigations and returns each decision. */
function walk(start: string, steps: { url: string; gesture?: boolean; replaced?: boolean }[]): NavDecision[] {
  let from = start
  let inDetour = false
  return steps.map((s) => {
    const d = decideNavigation({
      fromUrl: from,
      toUrl: s.url,
      inDetour,
      userGesture: s.gesture ?? true,
      replaced: s.replaced ?? false
    })
    if (d === 'detour-start') inDetour = true
    if (d === 'detour-end') inDetour = false
    from = s.url
    return d
  })
}

describe('isAuthUrl', () => {
  it.each([
    'https://accounts.google.com/v3/signin/identifier?client_id=x',
    'https://appleid.apple.com/auth/authorize',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    'https://github.com/login/oauth/authorize?client_id=x',
    'https://acme.okta.com/app/x/sso/saml',
    'https://checkout.stripe.com/c/pay/cs_test_123',
    'https://www.paypal.com/checkoutnow?token=EC-1',
    'https://app.apparath.com/api/auth/callback/google?code=abc&state=xyz',
    'https://sso.company.com/start'
  ])('treats %s as a detour page', (url) => expect(isAuthUrl(url)).toBe(true))

  it.each([
    'https://en.wikipedia.org/wiki/Matcha',
    'https://github.com/emilnator/orbit',
    'https://www.google.com/search?q=green+tea',
    'https://app.apparath.com/dashboard',
    'https://www.youtube.com/watch?v=abc'
  ])('treats %s as a normal page', (url) => expect(isAuthUrl(url)).toBe(false))
})

describe('siteOf', () => {
  it('groups subdomains', () => {
    expect(siteOf('https://app.apparath.com/x')).toBe('apparath.com')
    expect(siteOf('https://www.bbc.co.uk/news')).toBe('bbc.co.uk')
  })
})

describe('decideNavigation', () => {
  it('folds a full Google sign-in into the login node', () => {
    const d = walk('https://apparath.com/login', [
      { url: 'https://accounts.google.com/v3/signin/identifier?client_id=x' },
      { url: 'https://accounts.google.com/v3/signin/challenge/pwd?TL=1' },
      { url: 'https://accounts.google.com/signin/oauth/consent?authuser=0' },
      { url: 'https://app.apparath.com/api/auth/callback/google?code=a&state=b', gesture: false },
      { url: 'https://app.apparath.com/dashboard', gesture: false }
    ])
    expect(d).toEqual(['detour-start', 'detour-step', 'detour-step', 'detour-step', 'detour-end'])
  })

  it('a typed accounts.google.com is ordinary browsing', () => {
    const d = walk('https://accounts.google.com/', [{ url: 'https://accounts.google.com/security' }])
    expect(d).toEqual(['branch'])
  })

  it('script redirects and history replaces merge', () => {
    expect(walk('https://a.com/', [{ url: 'https://b.com/', gesture: false }])).toEqual(['merge'])
    expect(walk('https://a.com/', [{ url: 'https://a.com/next', replaced: true }])).toEqual(['merge'])
  })

  it('clicked links branch', () => {
    expect(walk('https://en.wikipedia.org/wiki/Green_tea', [{ url: 'https://en.wikipedia.org/wiki/Matcha' }])).toEqual([
      'branch'
    ])
  })

  it('a site linking to its own login page is a normal step', () => {
    expect(walk('https://apparath.com/', [{ url: 'https://apparath.com/login' }])).toEqual(['branch'])
  })

  it('honours sign-in hosts added in Settings', () => {
    expect(isAuthUrl('https://portal.acme.io/start')).toBe(false)
    expect(isAuthUrl('https://portal.acme.io/start', ['acme.io'])).toBe(true)
    const d = decideNavigation({
      fromUrl: 'https://app.example.com/',
      toUrl: 'https://portal.acme.io/start',
      inDetour: false,
      userGesture: true,
      replaced: false,
      extraAuthHosts: ['portal.acme.io']
    })
    expect(d).toBe('detour-start')
  })

  it('merges same-site links when sameSiteLinks is replace, while cross-site links still branch', () => {
    const same = decideNavigation({
      fromUrl: 'https://en.wikipedia.org/wiki/Green_tea',
      toUrl: 'https://en.wikipedia.org/wiki/Matcha',
      inDetour: false,
      userGesture: true,
      replaced: false,
      sameSiteLinks: 'replace'
    })
    const cross = decideNavigation({
      fromUrl: 'https://en.wikipedia.org/wiki/Green_tea',
      toUrl: 'https://example.org/matcha',
      inDetour: false,
      userGesture: true,
      replaced: false,
      sameSiteLinks: 'replace'
    })
    expect(same).toBe('merge')
    expect(cross).toBe('branch')
  })
})

describe('decideInPageNavigation', () => {
  it('ends a sign-in when the app tidies the OAuth return out of the address', () => {
    // Back from the provider on ?code&state (still a detour step), then the
    // single-page app replaces the address with a clean one in-page.
    expect(decideNavigation({ fromUrl: 'https://accounts.google.com/o/oauth2/auth', toUrl: 'https://miruro.cx/?code=abc&state=xyz', inDetour: true, userGesture: false, replaced: false })).toBe('detour-step')
    expect(decideInPageNavigation({ toUrl: 'https://miruro.cx/', inDetour: true })).toBe('detour-end')
  })

  it('stays in the flow while the in-page address is still a sign-in step', () => {
    expect(decideInPageNavigation({ toUrl: 'https://miruro.cx/auth/callback#token', inDetour: true })).toBe('stay')
    expect(decideInPageNavigation({ toUrl: 'https://login.example.com/step-2', inDetour: true })).toBe('stay')
  })

  it('honors sign-in hosts added in Settings', () => {
    expect(decideInPageNavigation({ toUrl: 'https://id.mycorp.net/done', inDetour: true, extraAuthHosts: ['mycorp.net'] })).toBe('stay')
  })

  it('does nothing outside a sign-in', () => {
    expect(decideInPageNavigation({ toUrl: 'https://miruro.cx/watch/1', inDetour: false })).toBe('stay')
  })
})
