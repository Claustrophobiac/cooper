import { expect, it } from 'vitest'
import { SidebarStream, applySidebarUpdate } from './sidebar-state'
import type { Snapshot } from './types'

function fixture() {
  const stream = new SidebarStream()
  const state = {
    activeSpaceId: 'home',
    paths: ['a', 'b'].map(id => ({
      id, title: id, nodes: [{ id, pathId: id, title: id, url: 'https://example.org', scrollY: 0 }]
    })),
    loadProgress: {}
  } as Snapshot
  let received: Snapshot | null = null
  function send(reset = false) {
    const message = structuredClone(reset ? stream.reset(state) : stream.next(state))
    received = applySidebarUpdate(received, message)
    expect(received).toEqual(state)
    return { message, paths: received!.paths }
  }
  return { state, send, stream }
}

it('omits unchanged paths and retains their renderer references', () => {
  const { state, send } = fixture()
  const first = send()
  expect(first.message).toHaveProperty('full')
  state.loadProgress.a = 0.5
  const next = send()
  expect(next.message).toEqual({ state: { activeSpaceId: 'home', loadProgress: { a: 0.5 } }, replacements: [] })
  expect(next.paths).toBe(first.paths)
})

it('detects in-place edits, moves and removals without mutating prior snapshots', () => {
  const { state, send } = fixture()
  const first = send()
  const [a,b] = state.paths
  const node = a.nodes[0]
  node.title = 'new'
  const next = send()
  expect(next.paths[1]).toBe(first.paths[1])
  expect(first.paths[0].nodes[0].title).toBe('a')
  node.scrollY = 42
  send()
  node.url = 'https://example.com'
  send()
  a.manualPlacement = true
  send()
  delete a.manualPlacement
  send()
  node.pathId = b.id
  b.nodes.push(a.nodes.pop()!)
  send()
  b.nodes.reverse()
  send()
  b.nodes.pop()
  send()
})

it('resets for structural changes, profile changes and new subscriptions', () => {
  const { state, send, stream } = fixture()
  send()
  state.paths.reverse()
  expect(send().message).toHaveProperty('full')
  state.paths.pop()
  expect(send().message).toHaveProperty('full')
  state.activeSpaceId = 'other'
  expect(send().message).toHaveProperty('full')
  expect(applySidebarUpdate(null, stream.next(state))).toBeNull()
  expect(send(true).message).toHaveProperty('full')
})
