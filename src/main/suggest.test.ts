import { describe, expect, it } from 'vitest'
import { parseSuggestions, searchSuggestions } from './suggest'

const reply = (body: unknown, ok = true) => async () => ({ ok, json: async () => body }) as Response

describe('search suggestions', () => {
  it('reads the OpenSearch shape', () => {
    expect(parseSuggestions(['cl', ['claude', 'clock', 3]])).toEqual(['claude', 'clock'])
    expect(parseSuggestions({})).toEqual([])
  })
  it('drops the query itself and caps at four', async () => {
    const got = await searchSuggestions('google', 'cl', reply(['cl', ['cl', 'a', 'b', 'c', 'd', 'e']]))
    expect(got).toEqual(['a', 'b', 'c', 'd'])
  })
  it('gives nothing for an empty query, an engine without an endpoint, or a failure', async () => {
    expect(await searchSuggestions('google', '  ', reply(['', ['x']]))).toEqual([])
    expect(await searchSuggestions('kagi', 'cl', reply(['cl', ['x']]))).toEqual([])
    expect(await searchSuggestions('google', 'cl', reply(null, false))).toEqual([])
    expect(await searchSuggestions('google', 'cl', async () => { throw new Error('offline') })).toEqual([])
  })
})
