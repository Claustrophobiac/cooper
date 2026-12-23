import type { IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { guardWebStore } from './web-store-guard'

const ID = 'ghmbeldphafepmbegfdlkpapadhbakde'
const STORE = 'https://chromewebstore.google.com'

function call(channel: string, origin: string, args: unknown[], subframe = false) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>()
  const ipc = { handle: (name: string, fn: (...a: never[]) => unknown) => void handlers.set(name, fn as never) }
  guardWebStore(ipc)
  const listener = vi.fn(() => 'ran')
  ipc.handle(channel, listener)
  const frame = { origin }
  const event = { senderFrame: frame, sender: { mainFrame: subframe ? {} : frame } } as unknown as IpcMainInvokeEvent
  return handlers.get(channel)!(event, ...args)
}

describe('guardWebStore', () => {
  it('lets the real store install and remove extensions', () => {
    expect(call('chromeWebstore.beginInstall', STORE, [{ id: ID }])).toBe('ran')
    expect(call('chrome.management.uninstall', STORE, [ID])).toBe('ran')
    expect(call('chrome.management.getAll', STORE, [])).toBe('ran')
  })

  it.each([STORE + '.evil.com', STORE + ':8443', 'http://chromewebstore.google.com', 'https://evil.com', 'null'])(
    'ignores %s', origin => {
      expect(call('chrome.management.getAll', origin, [])).toBeUndefined()
      expect(call('chrome.management.uninstall', origin, [ID])).toBeUndefined()
      expect(call('chromeWebstore.beginInstall', origin, [{ id: ID }])).toBeUndefined()
    })

  it.each(['../audit-decoy', '../../../..', '', '.', ID + '/..', ID.toUpperCase(), null, [ID]])(
    'ignores the extension ID %j even from the store', id => {
      expect(call('chrome.management.uninstall', STORE, [id])).toBeUndefined()
      expect(call('chromeWebstore.beginInstall', STORE, [{ id }])).toBeUndefined()
    })

  it('ignores frames inside the store and leaves other channels alone', () => {
    expect(call('chrome.management.getAll', STORE, [], true)).toBeUndefined()
    expect(call('cooper', 'file://', [])).toBe('ran')
  })
})
