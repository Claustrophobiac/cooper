import { describe, expect, it } from 'vitest'
import type { Pin } from '../shared/types'
import { PinActivity, restingPin } from './pin-activity'

const url = 'https://web.whatsapp.com/'
const pin: Pin = {
  id: 'p', spaceId: 's', pinnedUrl: url, url, title: 'Family', customTitle: true,
  favicon: 'https://web.whatsapp.com/base.ico', order: 0, createdAt: 0
}

describe('live pin activity', () => {
  it('keeps the custom name, prefers native changes and clears the count', () => {
    const live = new PinActivity()
    expect(live.setIcon(pin.favicon)).toBe(pin.favicon)
    expect(live.setTitle(url, '(22) WhatsApp')).toBe('WhatsApp')
    expect(live.snapshot(pin)).toMatchObject({ title: 'Family', unread: { count: '22', native: false } })
    expect(live.setIcon('data:image/png;base64,live')).toBeNull()
    expect(live.snapshot(pin).unread?.native).toBe(true)
    live.setTitle(url, 'WhatsApp')
    live.setIcon(pin.favicon)
    expect(live.snapshot(pin)).toEqual(pin)
  })

  it('retains a preloaded icon and isolates accounts and sleeping pins', () => {
    const first = new PinActivity()
    const second = new PinActivity()
    first.setIcon('data:image/png;base64,first')
    first.setTitle(url, '(3) WhatsApp')
    second.setTitle(url, '(6) WhatsApp')
    expect(first.snapshot(pin)).toMatchObject({ favicon: 'data:image/png;base64,first', unread: { count: '3' } })
    expect(second.snapshot(pin)).toMatchObject({ favicon: pin.favicon, unread: { count: '6' } })
    expect(restingPin(pin)).toEqual(pin)
    expect(restingPin({ ...pin, customTitle: false, title: '(22) WhatsApp', favicon: 'data:image/png;base64,old' }))
      .toMatchObject({ title: 'WhatsApp', favicon: null })
  })

  it('keeps full Gmail counts and ignores other folders and unrelated sites', () => {
    const live = new PinActivity()
    const gmail = 'https://mail.google.com/mail/u/0/'
    expect(live.setTitle(gmail, 'Inbox (1,234) - Work')).toBe('Inbox - Work')
    expect(live.snapshot(pin).unread?.count).toBe('1234')
    for (const [site, title] of [[gmail, 'Spam (45)'], [url, '(0) WhatsApp'],
      ['https://web.whatsapp.com.example.org/', '(22) Article'], ['about:blank', '(2) Test']]) {
      live.setTitle(site, title)
      expect(live.snapshot(pin).unread).toBeUndefined()
    }
  })

  it('follows native favicon changes even without a title count', () => {
    const live = new PinActivity()
    live.setIcon('https://example.org/base.ico')
    expect(live.setIcon('https://example.org/notification.ico')).toBeNull()
    expect(live.snapshot(pin).favicon).toBe('https://example.org/notification.ico')
    live.setIcon(null)
    expect(live.snapshot(pin)).toEqual(pin)
  })
})
