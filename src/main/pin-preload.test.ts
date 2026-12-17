import { expect, test } from 'vitest'
import type { Pin } from '../shared/types'
import { budget, eligible, rankedPins, weight } from './pin-preload'

test('Smart limits concurrent prepared pages and rounds down on battery', () => {
  const tiers = [8, 16, 24, 32]
  const smart = { pinPreload: 'smart', memoryMode: 'balanced' } as const
  expect(tiers.map(ram => budget(smart, ram, false))).toEqual([1, 2, 3, 4])
  expect(tiers.map(ram => budget(smart, ram, true))).toEqual([0, 1, 1, 2])
  expect(tiers.map(ram => budget({ ...smart, memoryMode: 'performance' }, ram, false))).toEqual([2, 3, 4, 6])
  expect(budget({ ...smart, pinPreload: 'off' }, 64, false)).toBe(0)
  expect(budget({ pinPreload: 'always', memoryMode: 'saver' }, 64, false)).toBe(0)
  expect(budget({ ...smart, pinPreload: 'always' }, 8, false)).toBe(Infinity)
})

test('usage halves weekly, explicit unload wins and grid order breaks ties', () => {
  const week = 7 * 86400_000
  const now = week * 4
  const pins = ['a','b','c','d','e','f'].map((id, order) => ({ id, order } as Pin))
  const usage = new Map([
    ['b', { score: 3, last: now - 2 * week }],
    ['c', { score: 1, last: now }],
    ['d', { keep: true, unloaded: true }],
    ['e', { keep: true }]
  ])
  expect(weight(usage.get('b'), now)).toBe(0.75)
  expect(rankedPins(pins, usage, null, now).map(p => p.id)).toEqual(['e','c','b','a','f'])
  expect(rankedPins(pins, usage, 'f', now).map(p => p.id)).toEqual(['e','f','c','b','a'])
})

test('skip sign-in, credentials, sensitive actions and non-web URLs', () => {
  for (const url of ['file:///home', 'mailto:user@example.test', 'https://user:pass@example.test/',
    'https://example.test/signout', 'https://example.test/?access_token=abc',
    'https://example.test/%6Cogout', 'https://identity.example.test/']) {
    expect(eligible(url, ['identity.example.test']), url).toBe(false)
  }
  expect(eligible('https://example.test/inbox', [])).toBe(true)
})
