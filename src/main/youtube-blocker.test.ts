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

it('isolates repeated proxyApplyFn helpers on non-YouTube domains like Pinterest', () => {
  const engine = YouTubeSafeBlocker.parse([
    'pinterest.com##+js(wrap, first)',
    'pinterest.com##+js(wrap, second)'
  ].join('\n'))
  engine.updateResources(JSON.stringify({
    resources: [],
    scriptlets: [
      {
        name: 'proxy-apply.fn',
        aliases: [],
        dependencies: [],
        body: `function proxyApplyFn() {
          if (proxyApplyFn.nativeToString === undefined) {
            proxyApplyFn.nativeToString = Function.prototype.toString
            Function.prototype.toString = new Proxy(Function.prototype.toString, {
              apply(_t, thisArg) {
                return proxyApplyFn.nativeToString.call(thisArg)
              }
            })
          }
        }`
      },
      {
        name: 'wrap.js',
        aliases: [],
        dependencies: ['proxy-apply.fn'],
        body: 'function wrap(label) { proxyApplyFn(); globalThis.seen.push(label) }'
      }
    ]
  }), 'fixture')
  const cached = YouTubeSafeBlocker.deserialize(engine.serialize())
  const { scripts } = cached.getCosmeticsFilters({
    hostname: 'www.pinterest.com', domain: 'pinterest.com', url: 'https://www.pinterest.com/'
  })
  expect(scripts).toHaveLength(2)

  // Both separate execution and batched execution must keep proxyApplyFn local
  // so Function.prototype.toString does not recurse infinitely or leak globals.
  for (const exec of [
    (page: ReturnType<typeof createContext>) => { for (const s of scripts) runInContext(s, page) },
    (page: ReturnType<typeof createContext>) => runInContext(bundleInjectedScripts(scripts), page)
  ]) {
    const page = createContext({ seen: [] })
    exec(page)
    expect(page.seen.sort()).toEqual(['first', 'second'])
    expect(runInContext('(() => {}).toString()', page)).toBe('() => {}')
    expect(runInContext('typeof proxyApplyFn', page)).toBe('undefined')
    expect(runInContext('typeof scriptletGlobals', page)).toBe('undefined')
  }
})

it('prevents var and function declarations in raw bundled scriptlets from leaking to globalThis', () => {
  const bundled = bundleInjectedScripts([
    'var leakedVar = 1; function leakedFn() { return 1 }',
    'var leakedVar = 2; function leakedFn() { return 2 }'
  ])
  const page = createContext({})
  runInContext(bundled, page)
  expect(runInContext('typeof leakedVar', page)).toBe('undefined')
  expect(runInContext('typeof leakedFn', page)).toBe('undefined')
})
