import { createContext, runInContext } from 'node:vm'
import { expect, it } from 'vitest'
import { YouTubeSafeBlocker } from './youtube-blocker'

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
  for (const script of scripts) runInContext(script, page)
  expect(page.values.sort()).toEqual(['first', 'second'])
  expect(runInContext('typeof JSONPath', page)).toBe('undefined')
})
