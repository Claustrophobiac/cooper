import type { Session } from 'electron'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const netRequest = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ net: { request: netRequest } }))

import { parseHead, peekPage } from './peek'

describe('parseHead', () => {
  it('reads the title and decodes entities', () => {
    const html = '<html><head><title>\n  Privacy Policy \\ Anthropic &amp; Co &#39;x&#39;</title></head>'
    expect(parseHead(html, 'https://www.anthropic.com/legal/privacy').title).toBe("Privacy Policy \\ Anthropic & Co 'x'")
  })

  it('leaves impossible character codes as they are', () => {
    expect(parseHead('<title>a &#9999999; b &#x110000;</title>', 'https://a.com').title).toBe('a &#9999999; b &#x110000;')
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

describe('peekPage opened from a page', () => {
  type Answer = { redirect: string } | { title: string }
  const answers = new Map<string, Answer>()
  const sent: [string, string][] = []

  beforeEach(() => {
    answers.clear()
    sent.length = 0
    netRequest.mockImplementation(({ url, credentials }: { url: string; credentials: string }) => {
      sent.push([url, credentials])
      const req = Object.assign(new EventEmitter(), {
        setHeader() {},
        abort() {},
        end() {
          const answer = answers.get(url)!
          if ('redirect' in answer) {
            req.emit('redirect', 302, 'GET', answer.redirect, {})
            req.emit('error', new Error('Redirect was cancelled'))
            return
          }
          const body = Readable.from([Buffer.from(`<title>${answer.title}</title>`)])
          req.emit('response', Object.assign(body, { statusCode: 200, headers: { 'content-type': 'text/html' } }))
        }
      })
      return req
    })
  })

  it('sends cookies only on the hops that stay on the page\'s own site', async () => {
    answers.set('https://evil.example/redir', { redirect: 'https://bank.example/secret' })
    answers.set('https://bank.example/secret', { title: 'Loaded' })
    expect((await peekPage({} as Session, 'https://evil.example/redir', 'https://evil.example/'))?.title).toBe('Loaded')
    expect(sent).toEqual([
      ['https://evil.example/redir', 'include'],
      ['https://bank.example/secret', 'omit']
    ])
  })

  it('does not name a private page after its sign-in form', async () => {
    answers.set('https://docs.google.com/document/d/1', { redirect: 'https://accounts.google.com/signin' })
    answers.set('https://accounts.google.com/signin', { title: 'Sign in' })
    expect(await peekPage({} as Session, 'https://docs.google.com/document/d/1', 'https://chat.example/')).toBeNull()
  })

  it('gives up on endless redirects', async () => {
    answers.set('https://loop.example/', { redirect: 'https://loop.example/' })
    expect(await peekPage({} as Session, 'https://loop.example/', 'https://chat.example/')).toBeNull()
    expect(sent.length).toBe(6)
  })
})
