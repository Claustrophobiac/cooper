import { describe, expect, it } from 'vitest'
import { RecentTabs } from './tab-cycle'
import { TrailEngine } from './trails'

function setup() {
  let time = 100
  const engine = new TrailEngine(undefined, () => ++time)
  const space = engine.ensureSpace()
  const trail = engine.createTrail(space.id)
  const root = engine.addNode(trail.id, null, 'https://example.com', { focus: true })
  const child = engine.addNode(trail.id, root.id, 'https://example.com/docs', { focus: true })
  const pin = engine.createPin(space.id, 'https://mail.test')
  const recent = new RecentTabs(engine)
  recent.visit('pin', pin.id)
  const active = { kind: 'pin' as const, targetId: pin.id }
  return { engine, recent, root, child, active }
}

describe('recent tab cycling', () => {
  it('toggles between a pin and the exact nested page on separate taps', () => {
    const { engine, recent, child, active } = setup()
    const previous = recent.start(engine, active)!.step(1)
    expect(previous).toEqual({ kind: 'node', targetId: child.id })
    recent.visit(previous.kind, previous.targetId)
    expect(recent.start(engine, previous)!.step(1)).toEqual(active)
  })

  it('freezes visits during a hold, wraps, reverses and leaves no trace on cancel', () => {
    const { engine, recent, root, child, active } = setup()
    const cycle = recent.start(engine, active)!
    expect(cycle.step(1).targetId).toBe(child.id)
    expect(cycle.step(1).targetId).toBe(root.id)
    expect(cycle.step(1)).toEqual(active)
    expect(cycle.step(-1).targetId).toBe(root.id)
    expect(recent.start(engine, active)!.step(1).targetId).toBe(child.id)
  })

  it('skips closed pages, other profiles and never visited background pages', () => {
    const { engine, recent, root, child, active } = setup()
    engine.addNode(root.trailId, root.id, 'https://background.test', { focus: false })
    const other = engine.createPin(engine.createSpace('Other').id, 'https://other.test')
    recent.visit('pin', other.id)
    engine.closeNode(child.id, 'page')
    expect(recent.start(engine, active)!.step(1).targetId).toBe(root.id)
    engine.closeTrail(root.trailId)
    expect(recent.start(engine, active)).toBeNull()
    expect(recent.start(engine, null)!.step(1)).toEqual(active)
  })
})
