import type { IpcMainInvokeEvent } from 'electron'
import { expect, it, vi } from 'vitest'
import { AdBlock } from './adblock'
import { YouTubeSafeBlocker } from './youtube-blocker'

vi.mock('./filter-worker?nodeWorker', () => ({ default: vi.fn() }))

it('keeps cosmetic scripts in the requesting document across a YouTube refresh', () => {
  const adblock = new AdBlock('unused')
  const engine = YouTubeSafeBlocker.parse('youtube.com##.ad')
  vi.spyOn(engine, 'getCosmeticsFilters').mockReturnValue({
    active: true, extended: [], styles: '', scripts: ['window.hooksInstalled = true']
  })
  adblock['blocker'] = engine
  const sender = { isDestroyed: () => false, executeJavaScript: vi.fn() }
  const frame = { detached: false, executeJavaScript: vi.fn().mockResolvedValue(undefined) }
  const inject = (senderFrame: typeof frame | null) => adblock['injectCosmetics'](
    { sender, senderFrame } as unknown as IpcMainInvokeEvent, 'https://www.youtube.com/results'
  )

  inject(frame)
  frame.detached = true
  inject(frame)
  inject(null)
  expect(frame.executeJavaScript).toHaveBeenCalledTimes(1)
  expect(sender.executeJavaScript).not.toHaveBeenCalled()
})
