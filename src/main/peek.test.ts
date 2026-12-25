import { describe, expect, it } from 'vitest'
import { parseHead } from './peek'

describe('parseHead', () => {
  it('reads the title and decodes entities', () => {
    const html = '<html><head><title>\n  Privacy Policy \\ Anthropic &amp; Co &#39;x&#39;</title></head>'
    expect(parseHead(html, 'https://www.anthropic.com/legal/privacy').title).toBe("Privacy Policy \\ Anthropic & Co 'x'")
  })

  it('prefers og:title only when there is no <title>', () => {
    expect(parseHead('<meta property="og:title" content="OG Name"><title>Real</title>', 'https://a.com').title).toBe('Real')
    expect(parseHead('<meta property="og:title" content="OG Name">', 'https://a.com').title).toBe('OG Name')
  })

  it('resolves the icon link against the page, else falls back to /favicon.ico', () => {
    const html = '<link rel="shortcut icon" href="/static/fav.png"><title>x</title>'
    expect(parseHead(html, 'https://a.com/b/c').icon).toBe('https://a.com/static/fav.png')
    expect(parseHead('<link href="i.svg" rel="icon">', 'https://a.com/b/c').icon).toBe('https://a.com/b/i.svg')
    expect(parseHead('<title>x</title>', 'https://a.com/b').icon).toBe('https://a.com/favicon.ico')
  })

  it('ignores apple-touch and mask icons when a plain icon exists', () => {
    const html = '<link rel="apple-touch-icon" href="/big.png"><link rel="icon" href="/small.ico">'
    expect(parseHead(html, 'https://a.com').icon).toBe('https://a.com/small.ico')
  })

  it('returns an empty title when there is none and strips unsafe non-web icon schemes', () => {
    expect(parseHead('<p>hi</p>', 'https://a.com').title).toBe('')
    expect(parseHead('<link rel="icon" href="file://attacker/share/icon.ico"><title>x</title>', 'https://a.com').icon).toBeNull()
    expect(parseHead('<link rel="icon" href="javascript:alert(1)"><title>x</title>', 'https://a.com').icon).toBeNull()
  })
})
