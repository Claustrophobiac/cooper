import { describe, expect, it } from 'vitest'
import {
  formatPopupWindowTitle,
  fullscreenNoticeHost,
  popupDisplayHost,
  sanitizeWindowTitle
} from './popup-title'

describe('sanitizeWindowTitle', () => {
  it('strips ASCII/C1 control chars, BiDi overrides, zero-width chars, and collapses whitespace', () => {
    expect(sanitizeWindowTitle('Sign\t\nin\x07\x00 now')).toBe('Sign in now')
    expect(sanitizeWindowTitle('\u202eFake\u202c\u2066Bank\u2069\u200f')).toBe('Fake Bank')
    expect(sanitizeWindowTitle('\u200b\ufeff  Normal   Title  ')).toBe('Normal Title')
  })

  it('caps excessively long titles with an ellipsis', () => {
    const long = 'A'.repeat(240)
    const clean = sanitizeWindowTitle(long)
    expect(clean.length).toBeLessThanOrEqual(180)
    expect(clean.endsWith('…')).toBe(true)
  })
})

describe('popupDisplayHost & formatPopupWindowTitle', () => {
  it('always starts with the real punycode-safe host followed by the sanitized page title', () => {
    expect(
      formatPopupWindowTitle({
        url: 'https://accounts.example.com/oauth',
        pageTitle: 'Sign in'
      })
    ).toBe('accounts.example.com — Sign in')

    // Cyrillic homograph domain canonicalizes to punycode
    expect(
      formatPopupWindowTitle({
        url: 'https://\u0430pple.com/login',
        pageTitle: 'Apple ID'
      })
    ).toBe('xn--pple-43d.com — Apple ID')

    // Page trying to impersonate another site in <title> cannot drop the real host prefix
    expect(
      formatPopupWindowTitle({
        url: 'https://evil.example/phish',
        pageTitle: '\u202eaccounts.google.com — Sign in'
      })
    ).toBe('evil.example — accounts.google.com — Sign in')
  })

  it('shortens a long host from the front so the real site stays visible', () => {
    const title = formatPopupWindowTitle({ url: `https://accounts.google.com.${'a'.repeat(50)}.evil.example/`, pageTitle: 'Sign in' })
    expect(title).toMatch(/^…a+\.evil\.example — Sign in$/)
  })

  it('shows opener host for about:blank popups, or "about:blank" when opener has no host', () => {
    expect(
      formatPopupWindowTitle({
        url: 'about:blank',
        pageTitle: 'Impersonated Bank',
        openerUrl: 'https://evil.example/start'
      })
    ).toBe('evil.example — Impersonated Bank')

    expect(
      formatPopupWindowTitle({
        url: 'about:blank',
        pageTitle: '',
        openerUrl: ''
      })
    ).toBe('about:blank')

    expect(
      formatPopupWindowTitle({
        url: 'about:blank',
        pageTitle: 'about:blank',
        openerUrl: 'https://shop.example/cart'
      })
    ).toBe('shop.example')
  })

  it('unwraps blob: URLs and avoids duplicating the host when title equals host', () => {
    expect(popupDisplayHost('blob:https://docs.example.com/1234-5678')).toBe('docs.example.com')
    expect(
      formatPopupWindowTitle({
        url: 'https://accounts.example.com/',
        pageTitle: 'accounts.example.com'
      })
    ).toBe('accounts.example.com')
  })
})

describe('fullscreenNoticeHost', () => {
  it('prefers the requesting iframe host and falls back to the top page host', () => {
    expect(fullscreenNoticeHost('https://player.vimeo.com/video/1', 'https://blog.example/post')).toBe(
      'player.vimeo.com'
    )
    expect(fullscreenNoticeHost('about:srcdoc', 'https://blog.example/post')).toBe('blog.example')
    expect(fullscreenNoticeHost(undefined, 'https://\u0430pple.com/video')).toBe('xn--pple-43d.com')
    expect(fullscreenNoticeHost(undefined, 'file:///Users/demo/movie.html')).toBe('This file')
  })
})
