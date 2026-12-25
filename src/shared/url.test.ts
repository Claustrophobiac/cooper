import { describe, expect, it } from 'vitest'
import { DEFAULT_SITE_SHORTCUTS, normalizeSettings } from './settings'
import { extractExternalUrls, matchSiteShortcut, resolveInput, resolveMailto, safeDisplayHost, siteLabel } from './url'

describe('site shortcuts', () => {
  it('matches keyword prefixes and builds search URLs', () => {
    const hit = matchSiteShortcut('yt green tea', DEFAULT_SITE_SHORTCUTS)
    expect(hit).toMatchObject({ query: 'green tea', shortcut: { keyword: 'yt', name: 'YouTube' } })
    expect(resolveInput('yt green tea', undefined, DEFAULT_SITE_SHORTCUTS)).toBe(
      'https://www.youtube.com/results?search_query=green%20tea'
    )
    expect(resolveInput('YT cats', undefined, DEFAULT_SITE_SHORTCUTS)).toBe(
      'https://www.youtube.com/results?search_query=cats'
    )
    expect(resolveInput('cats', undefined, DEFAULT_SITE_SHORTCUTS)).toContain('google.com/search?q=cats')
  })

  it('appends query when shortcut URL omits %s', () => {
    const url = resolveInput('mdn grid', undefined, [{ keyword: 'mdn', name: 'MDN', url: 'https://mdn.io/' }])
    expect(url).toBe('https://mdn.io/grid')
  })
})

describe('resolveMailto', () => {
  it('returns null for system mail app or non-mailto URLs', () => {
    expect(resolveMailto('mailto:hi@example.com', 'system')).toBeNull()
    expect(resolveMailto('https://example.com', 'gmail')).toBeNull()
  })

  it('builds a Gmail compose URL with to, subject, body, cc and bcc', () => {
    const url = resolveMailto(
      'mailto:alice@example.com?subject=Hello%20World&body=Line%201&cc=bob@example.com&bcc=carol@example.com',
      'gmail'
    )!
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe('https://mail.google.com/mail/')
    expect(u.searchParams.get('view')).toBe('cm')
    expect(u.searchParams.get('to')).toBe('alice@example.com')
    expect(u.searchParams.get('su')).toBe('Hello World')
    expect(u.searchParams.get('body')).toBe('Line 1')
    expect(u.searchParams.get('cc')).toBe('bob@example.com')
    expect(u.searchParams.get('bcc')).toBe('carol@example.com')
  })

  it('supports Fastmail, Outlook, Proton Mail and HEY', () => {
    expect(resolveMailto('mailto:a@b.com?subject=Hi', 'fastmail')).toContain('https://app.fastmail.com/mail/compose?')
    expect(resolveMailto('mailto:a@b.com?subject=Hi', 'outlook')).toContain('https://outlook.live.com/mail/0/deeplink/compose?')
    expect(resolveMailto('mailto:a@b.com?subject=Hi', 'proton')).toContain('https://mail.proton.me/u/0/compose?')
    expect(resolveMailto('mailto:a@b.com?subject=Hi', 'hey')).toContain('https://app.hey.com/messages/new?')
  })
})

describe('normalizeSettings', () => {
  it('fills defaults and clamps invalid values', () => {
    const s = normalizeSettings({
      theme: 'neon' as never,
      mailtoHandler: 'yahoo' as never,
      startupMode: 'oops' as never,
      downloadsClickMode: 'modal' as never,
      warmPages: 99,
      defaultZoom: 10
    })
    expect(s.theme).toBe('system')
    expect(s.mailtoHandler).toBe('system')
    expect(s.startupMode).toBe('restore')
    expect(s.downloadsClickMode).toBe('popover')
    expect(s.memoryMode).toBe('balanced')
    expect(s.defaultZoom).toBe(50)
  })

  it('defaults to folding paths not used today and respects saved choices', () => {
    expect(normalizeSettings({}).autoFoldMode).toBe('older')
    expect(normalizeSettings({ autoFoldMode: 'unknown' }).autoFoldMode).toBe('older')
    expect(normalizeSettings({ autoFoldMode: 'never' }).autoFoldMode).toBe('never')
    expect(normalizeSettings({ autoFoldMode: 'inactive' }).autoFoldMode).toBe('inactive')
  })

  it('migrates legacy autoFoldPaths=false to autoFoldMode=never', () => {
    expect(normalizeSettings({ autoFoldPaths: false }).autoFoldMode).toBe('never')
    expect(normalizeSettings({ autoFoldPaths: false, autoFoldMode: 'inactive' }).autoFoldMode).toBe('inactive')
  })
})

describe('extractExternalUrls', () => {
  it('extracts http/https URLs from Windows/Linux argv while ignoring exe, flags, and paths', () => {
    expect(
      extractExternalUrls([
        'C:\\Program Files\\Cooper\\Cooper.exe',
        '--allow-file-access-from-files',
        '.',
        'https://example.com/a?b=1',
        'http://localhost:3000/test',
        'not-a-url',
        'file:///C:/foo.html'
      ])
    ).toEqual(['https://example.com/a?b=1', 'http://localhost:3000/test'])
  })
})

describe('IDN/Punycode host display', () => {
  it('canonicalizes Cyrillic/homograph domains to Punycode and strips BiDi spoofing chars', () => {
    // Cyrillic 'а' (U+0430) + 'pple.com'
    expect(safeDisplayHost('https://\u0430pple.com/login')).toBe('xn--pple-43d.com')
    expect(siteLabel('https://\u0430pple.com/login')).toBe('xn--pple-43d.com')
    expect(safeDisplayHost('https://example.com\u202e/')).toBe('example.com')
    expect(safeDisplayHost('www.github.com')).toBe('www.github.com')
  })
})
