import { createContext, runInContext } from 'node:vm'
import { expect, it } from 'vitest'
import { YouTubeSafeBlocker, blockerAllowsGenericHides, bundleInjectedScripts } from './youtube-blocker'

it('runs YouTube filters with repeated helper declarations in the same page', () => {
  const engine = YouTubeSafeBlocker.parse([
    'youtube.com##+js(sample, first)',
    'youtube.com##+js(sample, second)',
    'youtube.com##.ad-slot'
  ].join('\n'))
  engine.updateResources(JSON.stringify({
    resources: [],
    scriptlets: [
      { name: 'helper.fn', aliases: [], dependencies: [], body: 'class JSONPath {}' },
      { name: 'sample.js', aliases: [], dependencies: ['helper.fn'],
        body: 'function sample(value) { globalThis.values.push(value) }' }
    ]
  }), 'fixture')
  const cached = YouTubeSafeBlocker.deserialize(engine.serialize())
  const { scripts, styles } = cached.getCosmeticsFilters({
    hostname: 'www.youtube.com', domain: 'youtube.com', url: 'https://www.youtube.com/shorts/example'
  })
  expect(styles).toContain('.ad-slot')
  expect(scripts).toHaveLength(2)
  const page = createContext({ values: [] })
  runInContext(bundleInjectedScripts(scripts), page)
  expect(page.values.sort()).toEqual(['first', 'second'])
  expect(runInContext('typeof JSONPath', page)).toBe('undefined')
})

it('isolates failing scriptlets inside a single batched payload', () => {
  const bundled = bundleInjectedScripts([
    'globalThis.seen.push("a")',
    'throw new Error("boom")',
    'globalThis.seen.push("b")'
  ])
  const page = createContext({ seen: [] })
  runInContext(bundled, page)
  expect(page.seen).toEqual(['a', 'b'])
})

it('disables DOM monitoring on $generichide sites like YouTube while keeping it on normal sites', () => {
  const engine = YouTubeSafeBlocker.parse([
    '@@||youtube.com^$generichide',
    '##.ad-banner'
  ].join('\n'))
  expect(blockerAllowsGenericHides(engine, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false)
  expect(blockerAllowsGenericHides(engine, 'https://example.com/article')).toBe(true)
})
