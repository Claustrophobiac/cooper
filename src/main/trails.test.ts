import { describe, expect, it } from 'vitest'
import { TrailEngine } from './trails'

function setup() {
  let t = 1000
  let id = 0
  const e = new TrailEngine(undefined, () => ++t, () => `id${++id}`)
  const space = e.ensureSpace()
  const trail = e.createTrail(space.id)
  return { e, trail }
}

/** Google → Green Tea → Matcha → Sencha, like the reference screenshot. */
function teaTrail() {
  const { e, trail } = setup()
  const google = e.addNode(trail.id, null, 'https://google.com/search?q=green+tea', { focus: true })
  const tea = e.addNode(trail.id, google.id, 'https://en.wikipedia.org/wiki/Green_tea', { focus: true })
  const matcha = e.addNode(trail.id, tea.id, 'https://en.wikipedia.org/wiki/Matcha', { focus: true })
  const sencha = e.addNode(trail.id, matcha.id, 'https://en.wikipedia.org/wiki/Sencha', { focus: true })
  return { e, trail, google, tea, matcha, sencha }
}

describe('TrailEngine', () => {
  it('builds a tree as you click through pages', () => {
    const { e, trail, tea, matcha } = teaTrail()
    expect(e.trailNodes(trail.id)).toHaveLength(4)
    expect(e.children(tea.id, trail.id).map((n) => n.id)).toEqual([matcha.id])
  })

  it('auto-titles the trail from its first page until renamed', () => {
    const { e, trail, google, tea } = teaTrail()
    e.updateNode(google.id, { title: 'Japanese Green Teas' })
    e.updateNode(tea.id, { title: 'Japanese Green Tea' })
    expect(trail.title).toBe('Japanese Green Teas')
    e.renameTrail(trail.id, 'Tea research')
    e.updateNode(google.id, { title: 'Something else' })
    expect(trail.title).toBe('Tea research')
    e.renameTrail(trail.id, '')
    expect(trail.title).toBe('Something else')
  })

  it('back goes to the parent and never deletes', () => {
    const { e, matcha, trail } = teaTrail()
    expect(e.backTarget()?.id).toBe(matcha.id)
    e.select(matcha.id)
    expect(e.trailNodes(trail.id)).toHaveLength(4)
  })

  it('back then clicking elsewhere makes a sibling branch', () => {
    const { e, trail, tea, matcha } = teaTrail()
    e.select(tea.id)
    const gyokuro = e.addNode(trail.id, tea.id, 'https://en.wikipedia.org/wiki/Gyokuro', { focus: true })
    expect(e.children(tea.id, trail.id).map((n) => n.id)).toEqual([matcha.id, gyokuro.id])
  })

  it('forward follows the most recently visited child', () => {
    const { e, trail, tea, matcha } = teaTrail()
    e.select(tea.id)
    const gyokuro = e.addNode(trail.id, tea.id, 'https://x/gyokuro', { focus: true })
    e.select(tea.id)
    expect(e.forwardTarget()?.id).toBe(gyokuro.id)
    e.select(matcha.id)
    e.select(tea.id)
    expect(e.forwardTarget()?.id).toBe(matcha.id)
  })

  it('background nodes do not steal focus', () => {
    const { e, trail, sencha } = teaTrail()
    e.addNode(trail.id, sencha.id, 'https://x/bg', { focus: false })
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('closing a page hands its place to its oldest child', () => {
    const { e, trail, google, tea, matcha, sencha } = teaTrail()
    const genmaicha = e.addNode(trail.id, tea.id, 'https://en.wikipedia.org/wiki/Genmaicha', { focus: false })
    e.closeNode(tea.id, 'page')
    expect(e.node(tea.id)).toBeUndefined()
    expect(e.node(matcha.id)?.parentId).toBe(google.id)
    expect(e.node(genmaicha.id)?.parentId).toBe(matcha.id)
    expect(e.node(sencha.id)?.parentId).toBe(matcha.id)
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('closing the top page keeps the trail and makes the next page its top', () => {
    const { e, trail, google, tea } = teaTrail()
    e.select(google.id)
    e.closeNode(google.id, 'page')
    expect(e.trails.has(trail.id)).toBe(true)
    expect(e.children(null, trail.id).map((n) => n.id)).toEqual([tea.id])
    expect(e.currentNode?.id).toBe(tea.id)
    expect(e.trails.get(trail.id)?.title).toBe(tea.title)
  })

  it('closing the current page moves to its parent', () => {
    const { e, matcha, sencha } = teaTrail()
    e.closeNode(sencha.id, 'page')
    expect(e.currentNode?.id).toBe(matcha.id)
  })

  it('closing a branch removes the node and everything under it', () => {
    const { e, trail, google, tea } = teaTrail()
    e.closeNode(tea.id, 'branch')
    expect(e.trailNodes(trail.id).map((n) => n.id)).toEqual([google.id])
    expect(e.currentNode?.id).toBe(google.id)
  })

  it('undo restores a closed branch and the current page', () => {
    const { e, trail, tea, sencha } = teaTrail()
    e.closeNode(tea.id, 'branch')
    expect(e.undoClose()).toBe(sencha.id)
    expect(e.trailNodes(trail.id)).toHaveLength(4)
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('undo restores the hand-over to the old parents', () => {
    const { e, trail, google, tea, matcha } = teaTrail()
    const genmaicha = e.addNode(trail.id, tea.id, 'https://en.wikipedia.org/wiki/Genmaicha', { focus: false })
    e.closeNode(google.id, 'page')
    e.closeNode(tea.id, 'page')
    e.undoClose()
    e.undoClose()
    expect(e.node(tea.id)?.parentId).toBe(google.id)
    expect(e.node(matcha.id)?.parentId).toBe(tea.id)
    expect(e.node(genmaicha.id)?.parentId).toBe(tea.id)
    expect(e.children(null, trail.id).map((n) => n.id)).toEqual([google.id])
  })

  it('closing and undoing a whole trail', () => {
    const { e, trail } = teaTrail()
    e.closeTrail(trail.id)
    expect(e.trails.size).toBe(0)
    expect(e.nodes.size).toBe(0)
    e.undoClose()
    expect(e.trails.size).toBe(1)
    expect(e.nodes.size).toBe(4)
    expect(e.currentTrailId).toBe(trail.id)
  })

  it('reports dirty rows and deletions for persistence', () => {
    const { e, tea } = teaTrail()
    e.drainChanges()
    e.closeNode(tea.id, 'branch')
    const c = e.drainChanges()
    expect(c.deletedNodeIds).toHaveLength(3)
    expect(e.drainChanges().deletedNodeIds).toHaveLength(0)
  })
  describe('detours', () => {
    it('keeps the original row while signing in, then becomes the landing page', () => {
      const { e, trail } = setup()
      const login = e.addNode(trail.id, null, 'https://apparath.com/login', { focus: true })
      e.updateNode(login.id, { title: 'Log in or sign up', favicon: 'a.png' })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin', title: 'Sign in', favicon: 'g.png' })
      expect(e.node(login.id)).toMatchObject({ url: 'https://accounts.google.com/signin', title: 'Log in or sign up', favicon: 'a.png' })
      e.updateNode(login.id, { url: 'https://app.apparath.com/dashboard' })
      e.endDetour(login.id)
      e.updateNode(login.id, { title: 'Apparath' })
      expect(e.node(login.id)).toMatchObject({ url: 'https://app.apparath.com/dashboard', title: 'Apparath' })
      expect(e.trailNodes(trail.id)).toHaveLength(1)
    })

    it('reverts to the original page when abandoned', () => {
      const { e, trail } = setup()
      const login = e.addNode(trail.id, null, 'https://apparath.com/login', { focus: true })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin' })
      expect(e.revertDetour(login.id)).toBe('https://apparath.com/login')
      expect(e.node(login.id)?.url).toBe('https://apparath.com/login')
      expect(e.inDetour(login.id)).toBe(false)
    })

    it('closing mid-flow and undoing restores the original page', () => {
      const { e, trail } = setup()
      const home = e.addNode(trail.id, null, 'https://apparath.com/', { focus: true })
      const login = e.addNode(trail.id, home.id, 'https://apparath.com/login', { focus: true })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin' })
      e.closeNode(login.id, 'branch')
      e.undoClose()
      expect(e.node(login.id)?.url).toBe('https://apparath.com/login')
    })
  })

  describe('spaces', () => {
    it('each space remembers its own current trail', () => {
      const { e, trail } = setup()
      const home = e.activeSpace
      e.addNode(trail.id, null, 'https://a.com', { focus: true })
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      expect(e.currentTrailId).toBeNull()
      const wt = e.createTrail(work.id)
      expect(e.activeSpaceId).toBe(work.id)
      e.switchSpace(home.id)
      expect(e.currentTrailId).toBe(trail.id)
      e.switchSpace(work.id)
      expect(e.currentTrailId).toBe(wt.id)
    })

    it('selecting a node in another space switches to that space', () => {
      const { e, trail } = setup()
      const n = e.addNode(trail.id, null, 'https://a.com', { focus: true })
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      e.select(n.id)
      expect(e.activeSpaceId).toBe(trail.spaceId)
    })

    it('cycles hues and orders new spaces last', () => {
      const { e } = setup()
      const b = e.createSpace('B')
      const c = e.createSpace('C')
      expect(e.orderedSpaces().map((s) => s.name)).toEqual(['Personal', 'B', 'C'])
      expect(b.hue).not.toBe(c.hue)
    })

    it('moving the current trail away keeps you in your space', () => {
      const { e, trail } = setup()
      const other = e.createTrail(trail.spaceId)
      e.addNode(other.id, null, 'https://b.com', { focus: false })
      e.selectTrail(trail.id)
      const work = e.createSpace('Work')
      e.moveTrail(trail.id, work.id)
      expect(e.activeSpaceId).toBe(other.spaceId)
      expect(e.currentTrailId).toBe(other.id)
      e.switchSpace(work.id)
      expect(e.currentTrailId).toBe(trail.id)
    })

    it('deleting a space removes its trails and moves to a neighbour', () => {
      const { e, trail } = setup()
      e.addNode(trail.id, null, 'https://a.com', { focus: true })
      const home = e.activeSpace
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      const wt = e.createTrail(work.id)
      const n = e.addNode(wt.id, null, 'https://w.com', { focus: true })
      expect(e.deleteSpace(work.id)).toEqual([n.id])
      expect(e.trails.has(wt.id)).toBe(false)
      expect(e.activeSpaceId).toBe(home.id)
      expect(e.currentTrailId).toBe(trail.id)
      expect(e.drainChanges().deletedSpaceIds).toEqual([work.id])
    })

    it('refuses to delete the last space', () => {
      const { e } = setup()
      expect(e.deleteSpace(e.activeSpace.id)).toEqual([])
      expect(e.spaces.size).toBe(1)
    })

    it('undo of a trail closed in another space brings you back there', () => {
      const { e, trail } = setup()
      e.addNode(trail.id, null, 'https://a.com', { focus: true })
      e.closeTrail(trail.id)
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      e.undoClose()
      expect(e.activeSpaceId).toBe(trail.spaceId)
    })
  })
})

describe('closing an empty trail', () => {
  it('leaves nothing to undo', () => {
    const { e, trail } = setup()
    e.closeTrail(trail.id)
    expect(e.trails.has(trail.id)).toBe(false)
    expect(e.canUndoClose).toBe(false)
  })
})

describe('trail order', () => {
  it('using a trail does not move it', () => {
    const { e, trail: first } = setup()
    const a = e.addNode(first.id, null, 'https://a.com', { focus: true })
    const second = e.createTrail(e.activeSpaceId!)
    e.addNode(second.id, null, 'https://b.com', { focus: true })
    e.select(a.id)
    expect(e.trailsInSpace(e.activeSpaceId!).map((t) => t.id)).toEqual([second.id, first.id])
  })

  it('after closing a trail, falls back to the most recently used one', () => {
    const { e, trail: first } = setup()
    const a = e.addNode(first.id, null, 'https://a.com', { focus: true })
    const second = e.createTrail(e.activeSpaceId!)
    e.addNode(second.id, null, 'https://b.com', { focus: true })
    const third = e.createTrail(e.activeSpaceId!)
    e.addNode(third.id, null, 'https://c.com', { focus: true })
    e.select(a.id)
    e.select(e.children(null, third.id)[0].id)
    e.closeTrail(third.id)
    expect(e.currentTrailId).toBe(first.id)
  })
})

describe('moving pages', () => {
  function twoTrails() {
    const { e, google, tea, matcha, sencha, trail } = teaTrail()
    const other = e.createTrail(e.activeSpaceId!)
    const coffee = e.addNode(other.id, null, 'https://en.wikipedia.org/wiki/Coffee', { focus: true })
    return { e, trail, google, tea, matcha, sencha, other, coffee }
  }

  it('moves a page and its branch under a page in another trail', () => {
    const { e, trail, google, tea, matcha, sencha, other, coffee } = twoTrails()
    expect(e.moveNode(tea.id, coffee.id)).toBe(true)
    expect(e.node(tea.id)).toMatchObject({ parentId: coffee.id, trailId: other.id })
    expect(e.node(matcha.id)?.trailId).toBe(other.id)
    expect(e.node(sencha.id)?.trailId).toBe(other.id)
    expect(e.trailNodes(trail.id).map((n) => n.id)).toEqual([google.id])
  })

  it('moves within a trail', () => {
    const { e, google, tea, sencha } = teaTrail()
    e.moveNode(sencha.id, tea.id)
    expect(e.node(sencha.id)?.parentId).toBe(tea.id)
    e.moveNode(sencha.id, google.id)
    expect(e.node(sencha.id)?.parentId).toBe(google.id)
  })

  it('refuses to move a page under itself or its own branch', () => {
    const { e, tea, sencha } = teaTrail()
    expect(e.moveNode(tea.id, sencha.id)).toBe(false)
    expect(e.moveNode(tea.id, tea.id)).toBe(false)
    expect(e.node(tea.id)?.parentId).not.toBe(sencha.id)
  })

  it('moving the page on screen keeps it on screen in its new trail', () => {
    const { e, trail, google, sencha, other, coffee } = twoTrails()
    e.select(sencha.id)
    e.moveNode(sencha.id, coffee.id)
    expect(e.currentTrailId).toBe(other.id)
    expect(e.currentNode?.id).toBe(sencha.id)
    expect(e.trails.get(trail.id)?.currentNodeId).not.toBe(sencha.id)
    expect(e.node(e.trails.get(trail.id)!.currentNodeId!)).toBeDefined()
    void google
  })

  it('a page dropped on no page becomes its own trail', () => {
    const { e, trail, tea, matcha } = teaTrail()
    expect(e.moveNode(tea.id, null)).toBe(true)
    const t = e.trails.get(e.node(tea.id)!.trailId)!
    expect(t.id).not.toBe(trail.id)
    expect(e.node(tea.id)?.parentId).toBeNull()
    expect(e.node(matcha.id)?.trailId).toBe(t.id)
    expect(t.title).toBe(tea.title)
  })

  it('moving the last pages out of a trail removes the empty trail', () => {
    const { e, trail, google, coffee } = twoTrails()
    e.moveNode(google.id, coffee.id)
    expect(e.trails.has(trail.id)).toBe(false)
    expect(e.drainChanges().deletedTrailIds).toContain(trail.id)
  })
})

describe('reordering trails', () => {
  function three() {
    const { e, trail: a } = setup()
    e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createTrail(e.activeSpaceId!)
    e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createTrail(e.activeSpaceId!)
    e.addNode(c.id, null, 'https://c.com', { focus: true })
    const ids = () => e.trailsInSpace(e.activeSpaceId!).map((t) => t.id)
    return { e, a, b, c, ids }
  }

  it('new trails go on top', () => {
    const { a, b, c, ids } = three()
    expect(ids()).toEqual([c.id, b.id, a.id])
  })

  it('moves a trail before another, or to the end', () => {
    const { e, a, b, c, ids } = three()
    e.reorderTrail(a.id, c.id)
    expect(ids()).toEqual([a.id, c.id, b.id])
    e.reorderTrail(a.id, null)
    expect(ids()).toEqual([c.id, b.id, a.id])
    e.reorderTrail(c.id, a.id)
    expect(ids()).toEqual([b.id, c.id, a.id])
  })

  it('persists the new order', () => {
    const { e, a, c } = three()
    e.drainChanges()
    const before = new Map([...e.trails.values()].map((t) => [t.id, t.order]))
    e.reorderTrail(a.id, c.id)
    const saved = new Map(e.drainChanges().trails.map((t) => [t.id, t.order]))
    // Every trail whose position value changed is written out.
    for (const t of e.trails.values()) if (t.order !== before.get(t.id)) expect(saved.get(t.id)).toBe(t.order)
    expect(saved.size).toBeGreaterThan(0)
  })

  it('a page pulled out becomes a trail where it was dropped', () => {
    const { e, a, b, c, ids } = three()
    const child = e.addNode(c.id, e.children(null, c.id)[0].id, 'https://c.com/x', { focus: true })
    e.moveNode(child.id, null, a.id)
    const t = e.node(child.id)!.trailId
    expect(ids()).toEqual([c.id, b.id, t, a.id])
  })

  it('a trail moved to another space goes on top there', () => {
    const { e, a } = three()
    const work = e.createSpace('Work')
    const w = e.createTrail(work.id)
    e.moveTrail(a.id, work.id)
    expect(e.trailsInSpace(work.id).map((t) => t.id)).toEqual([a.id, w.id])
  })
})
