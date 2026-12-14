import { describe, expect, it } from 'vitest'
import { adjustWhatsAppUserAgent, browserIdentity } from './ua'

const ua = 'Mozilla/5.0 Cooper/0.1.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'

describe('adjustWhatsAppUserAgent', () => {
  it.each(['User-Agent', 'user-agent'])('omits only Cooper from WhatsApp’s %s', (key) => {
    const headers = { [key]: ua }
    expect(adjustWhatsAppUserAgent('https://web.whatsapp.com/login', headers)).toBe(true)
    expect(headers[key]).toBe('Mozilla/5.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36')
    expect(adjustWhatsAppUserAgent('https://web.whatsapp.com/', headers)).toBe(false)
  })

  it.each([
    'https://accounts.google.com/v3/signin/identifier',
    'https://web.whatsapp.com.example.org/',
    'https://web.whatsapp.com@example.org/',
    'http://web.whatsapp.com/'
  ])('preserves the native User-Agent for %s', (url) => {
    const headers = { 'User-Agent': ua }
    expect(adjustWhatsAppUserAgent(url, headers)).toBe(false)
    expect(headers['User-Agent']).toBe(ua)
  })
})

describe('browserIdentity', () => {
  it.each(['Cooper', 'CooperDev', 'CooperBeta'])('normalizes %s once without changing the engine', name => {
    const input = ua.replace('Cooper', name)
    const normalized = browserIdentity(input, '0.1.0')
    expect(normalized).toBe(ua)
    expect(browserIdentity(normalized, '0.1.0')).toBe(ua)
  })
})
