import { describe, expect, it } from 'vitest'
import { RecentTabs } from './tab-cycle'
import { PathEngine } from './paths'

function setup() {
  let time = 100
  const engine = new PathEngine(undefined, () => ++time)
  const space = engine.ensureSpace()
  const path = engine.createPath(space.id)
  const root = engine.addNode(path.id, null, 'https://example.com', { focus: true })
  const child = engine.addNode(path.id, root.id, 'https://example.com/docs', { focus: true })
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

  it('holds the visible rows still on hover and resumes stepping from the pointed row', () => {
    const { engine, recent, active } = setup()
    for (let i = 0; i < 5; i++) {
      recent.visit('pin', engine.createPin(engine.activeSpace.id, 'https://test.example/' + i).id)
    }
    recent.visit(active.kind, active.targetId)
    const cycle = recent.start(engine, active)!
    cycle.step(1)
    const rows = cycle.visibleTabs
    expect(rows).toHaveLength(5)
    expect(cycle.pointAt(4)).toBe(true)
    expect(cycle.visibleTabs).toEqual(rows)
    expect(cycle.step(1)).toEqual(cycle.tabs[5])
    expect(cycle.start).toBe(3)
    for (const invalid of [2, 3.5, NaN, 8]) expect(cycle.pointAt(invalid)).toBe(false)
    expect(cycle.index).toBe(5)
    expect(cycle.pointAt(3)).toBe(true)
    expect(cycle.step(-1)).toEqual(rows[2])
    expect(recent.start(engine, active)!.session).not.toBe(cycle.session)
  })

  it('skips closed pages, other profiles and never visited background pages', () => {
    const { engine, recent, root, child, active } = setup()
    engine.addNode(root.pathId, root.id, 'https://background.test', { focus: false })
    const other = engine.createPin(engine.createSpace('Other').id, 'https://other.test')
    recent.visit('pin', other.id)
    engine.closeNode(child.id, 'page')
    expect(recent.start(engine, active)!.step(1).targetId).toBe(root.id)
    engine.closePath(root.pathId)
    expect(recent.start(engine, active)).toBeNull()
    expect(recent.start(engine, null)!.step(1)).toEqual(active)
  })
})
