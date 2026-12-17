import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { accountLocation, MailAccounts, mailbox } from './mail-accounts'

const root = 'https://mail.google.com/mail/u/1/'
const location = root + '#inbox/thread'
function page() {
  const wc = Object.assign(new EventEmitter(), {
    getURL: () => location, isDestroyed: () => false, isAudioMuted: () => false,
    setAudioMuted: vi.fn(), close: vi.fn()
  })
  return { webContents: wc } as unknown as Electron.WebContentsView
}

it('restores a live mailbox only for its originating tab and saves a safe restart location', () => {
  let saved = ''
  const accounts = new MailAccounts(data => { saved = data })
  const view = page()
  accounts.park('pin', view)
  expect(accounts.take('another', root)).toEqual({ url: root })
  expect(accounts.take('pin', root)).toEqual({ view, url: location })
  expect(view.webContents.setAudioMuted).toHaveBeenLastCalledWith(false)
  const restored = new MailAccounts(vi.fn(), saved)
  expect(restored.take('pin', root)).toEqual({ url: location })
  restored.release('pin', true)
  expect(restored.take('pin', root)).toEqual({ url: root })
})

it('never persists compose, search or callback data as an account location', () => {
  expect(accountLocation(root + '#inbox?compose=secret')).toBe(root)
  expect(accountLocation(root + '#search/private')).toBe(root)
  expect(accountLocation(root + '?code=secret')).toBe(root)
  expect(mailbox('https://mail.google.com.evil.example/mail/u/1/')).toBeUndefined()
  expect(mailbox('https://outlook.office.com/mail/0/inbox')).toBe('https://outlook.office.com/mail/0/')
})
