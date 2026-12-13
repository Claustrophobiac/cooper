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

  it('afterTrailId finds the next trail or null at the end', () => {
    const { e, a, b, c } = three()
    expect(e.afterTrailId(c.id)).toBe(b.id)
    expect(e.afterTrailId(b.id)).toBe(a.id)
    expect(e.afterTrailId(a.id)).toBeNull()
    expect(e.afterTrailId('missing')).toBeNull()
  })

  it('duplicating a top page opens a new trail right below it', () => {
    const { e, a, b, c, ids } = three()
    const bRoot = e.children(null, b.id)[0]
    e.updateNode(bRoot.id, { title: 'B Page', favicon: 'b.ico' })
    const copy = e.duplicateNode(bRoot.id)!
    expect(copy.trailId).not.toBe(b.id)
    expect(copy.parentId).toBeNull()
    expect(copy).toMatchObject({ url: 'https://b.com', title: 'B Page', favicon: 'b.ico' })
    expect(ids()).toEqual([c.id, b.id, copy.trailId, a.id])
    expect(e.currentNode?.id).toBe(copy.id)
    expect(e.trails.get(copy.trailId)?.title).toBe('B Page')
  })

  it('duplicating the last trail places the copy at the end', () => {
    const { e, a, b, c, ids } = three()
    const aRoot = e.children(null, a.id)[0]
    const copy = e.duplicateNode(aRoot.id)!
    expect(ids()).toEqual([c.id, b.id, a.id, copy.trailId])
  })

  it('duplicating a child page adds a sibling under the same parent', () => {
    const { e, trail, tea, matcha } = teaTrail()
    e.updateNode(matcha.id, { title: 'Matcha', favicon: 'm.ico' })
    const copy = e.duplicateNode(matcha.id)!
    expect(copy.trailId).toBe(trail.id)
    expect(copy.parentId).toBe(tea.id)
    expect(copy).toMatchObject({ url: matcha.url, title: 'Matcha', favicon: 'm.ico' })
    expect(e.children(tea.id, trail.id).map((n) => n.id)).toEqual([matcha.id, copy.id])
    expect(e.currentNode?.id).toBe(copy.id)
  })

  it('duplicating a missing node returns null', () => {
    const { e } = setup()
    expect(e.duplicateNode('nope')).toBeNull()
  })
})

describe('folders', () => {
  function sample() {
    let t = 1000
    let id = 0
    const e = new TrailEngine(undefined, () => ++t, () => `id${++id}`)
    const space = e.ensureSpace()
    const a = e.createTrail(space.id)
    const aRoot = e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createTrail(space.id)
    const bRoot = e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createTrail(space.id)
    const cRoot = e.addNode(c.id, null, 'https://c.com', { focus: true })
    const topIds = () => e.topItems(space.id).map((x) => `${x.kind}:${x.item.id}`)
    return { e, space, a, b, c, aRoot, bRoot, cRoot, topIds }
  }

  it('creates, renames, toggles, and orders folders alongside trails', () => {
    const { e, space, a, b, c, topIds } = sample()
    const f = e.createFolder(space.id, 'Research')
    expect(f.name).toBe('Research')
    expect(f.collapsed).toBe(false)
    expect(topIds()).toEqual([`folder:${f.id}`, `trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`])

    e.renameFolder(f.id, '  Tea Notes  ')
    expect(e.folders.get(f.id)?.name).toBe('Tea Notes')
    e.renameFolder(f.id, '   ') // blank keeps current name
    expect(e.folders.get(f.id)?.name).toBe('Tea Notes')

    expect(f.icon).toBe('')
    e.setFolderIcon(f.id, '🍵')
    expect(e.folders.get(f.id)?.icon).toBe('🍵')

    e.toggleFolder(f.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(true)

    e.reorderFolder(f.id, { kind: 'trail', id: a.id })
    expect(topIds()).toEqual([`trail:${c.id}`, `trail:${b.id}`, `folder:${f.id}`, `trail:${a.id}`])
    e.reorderFolder(f.id, null)
    expect(topIds()).toEqual([`trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`, `folder:${f.id}`])
  })

  it('createFolderWithTrail places the folder where the trail stood', () => {
    const { e, a, b, c, topIds } = sample()
    const f = e.createFolderWithTrail(b.id, 'Docs')!
    expect(topIds()).toEqual([`trail:${c.id}`, `folder:${f.id}`, `trail:${a.id}`])
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([b.id])
    expect(e.trails.get(b.id)?.folderId).toBe(f.id)
  })

  it('moves trails into, within, and out of folders', () => {
    const { e, space, a, b, c, topIds } = sample()
    const f = e.createFolder(space.id, 'Work')
    e.moveTrailToFolder(a.id, f.id, null)
    e.moveTrailToFolder(b.id, f.id, null)
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([a.id, b.id])

    // Reorder inside folder
    e.reorderTrail(b.id, a.id)
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([b.id, a.id])

    // Pull out before c
    e.moveTrailToFolder(b.id, null, { kind: 'trail', id: c.id })
    expect(e.trails.get(b.id)?.folderId).toBeNull()
    expect(topIds()).toEqual([`folder:${f.id}`, `trail:${b.id}`, `trail:${c.id}`])
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([a.id])
  })

  it('pulls a nested page into a folder or before a folder as a new trail', () => {
    const { e, space, c, cRoot, topIds } = sample()
    const f = e.createFolder(space.id, 'Saved')
    const child1 = e.addNode(c.id, cRoot.id, 'https://c.com/1', { focus: false })
    const child2 = e.addNode(c.id, cRoot.id, 'https://c.com/2', { focus: false })

    expect(e.moveNode(child1.id, null, null, { folderId: f.id })).toBe(true)
    const t1 = e.node(child1.id)!.trailId
    expect(e.trails.get(t1)?.folderId).toBe(f.id)
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([t1])

    expect(e.moveNode(child2.id, null, null, { beforeFolderId: f.id })).toBe(true)
    const t2 = e.node(child2.id)!.trailId
    expect(e.trails.get(t2)?.folderId).toBeNull()
    expect(topIds()[0]).toBe(`trail:${t2}`)
    expect(topIds()[1]).toBe(`folder:${f.id}`)
  })

  it('duplicating a top page inside a folder keeps the copy right below it in the same folder', () => {
    const { e, space, a, b, aRoot } = sample()
    const f = e.createFolder(space.id, 'Tea')
    e.moveTrailToFolder(a.id, f.id, null)
    e.moveTrailToFolder(b.id, f.id, null)
    const copy = e.duplicateNode(aRoot.id)!
    expect(e.trails.get(copy.trailId)?.folderId).toBe(f.id)
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([a.id, copy.trailId, b.id])
  })

  it('selecting a node inside a collapsed folder expands that folder', () => {
    const { e, space, a, aRoot } = sample()
    const f = e.createFolder(space.id, 'Archive')
    e.moveTrailToFolder(a.id, f.id, null)
    e.setFolderCollapsed(f.id, true)
    expect(e.folders.get(f.id)?.collapsed).toBe(true)
    e.select(aRoot.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(false)
  })

  it('ungroupFolder puts trails back at top level right where the folder stood', () => {
    const { e, a, b, c, topIds } = sample()
    const f = e.createFolderWithTrail(b.id, 'Group')!
    e.moveTrailToFolder(a.id, f.id, null)
    expect(topIds()).toEqual([`trail:${c.id}`, `folder:${f.id}`])
    e.ungroupFolder(f.id)
    expect(e.folders.has(f.id)).toBe(false)
    expect(topIds()).toEqual([`trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`])
    expect(e.trails.get(b.id)?.folderId).toBeNull()
    expect(e.trails.get(a.id)?.folderId).toBeNull()
  })

  it('closeFolder and undoClose remove and restore the folder and all its trails together', () => {
    const { e, a, b, c, bRoot } = sample()
    const f = e.createFolderWithTrail(b.id, 'Project')!
    e.moveTrailToFolder(a.id, f.id, null)
    e.select(bRoot.id)

    const removed = e.closeFolder(f.id)
    expect(removed).toHaveLength(2)
    expect(e.folders.has(f.id)).toBe(false)
    expect(e.trails.has(a.id)).toBe(false)
    expect(e.trails.has(b.id)).toBe(false)
    expect(e.currentTrailId).toBe(c.id)

    expect(e.undoClose()).toBe(bRoot.id)
    expect(e.folders.has(f.id)).toBe(true)
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([b.id, a.id])
    expect(e.currentNode?.id).toBe(bRoot.id)
  })

  it('undoing a closed trail whose folder was deleted restores it at top level', () => {
    const { e, a } = sample()
    const f = e.createFolderWithTrail(a.id, 'Temp')!
    e.closeTrail(a.id)
    e.closeFolder(f.id) // empty folder: quiet delete, doesn't push undo
    e.undoClose()
    expect(e.trails.get(a.id)?.folderId).toBeNull()
  })

  it('moving a folder to another profile moves its trails; moving a single trail clears folderId', () => {
    const { e, space, a, b, c, bRoot } = sample()
    const work = e.createSpace('Work')
    const f = e.createFolderWithTrail(b.id, 'Client')!
    e.moveTrailToFolder(a.id, f.id, null)
    e.select(bRoot.id)

    // Move single trail out of folder to another profile
    e.moveTrail(a.id, work.id)
    expect(e.trails.get(a.id)?.spaceId).toBe(work.id)
    expect(e.trails.get(a.id)?.folderId).toBeNull()

    // Move remaining folder to another profile
    e.moveFolder(f.id, work.id)
    expect(e.folders.get(f.id)?.spaceId).toBe(work.id)
    expect(e.trails.get(b.id)?.spaceId).toBe(work.id)
    expect(e.trails.get(b.id)?.folderId).toBe(f.id)
    expect(e.currentTrailId).toBe(c.id)
    expect(e.foldersInSpace(space.id)).toHaveLength(0)
    expect(e.foldersInSpace(work.id).map((x) => x.id)).toEqual([f.id])
  })

  it('deleteSpace deletes folders in that space and drainChanges reports folder changes', () => {
    const { e, space } = sample()
    const work = e.createSpace('Work')
    const f = e.createFolder(work.id, 'Work Folder')
    const created = e.drainChanges()
    expect(created.folders.map((x) => x.id)).toEqual([f.id])

    e.deleteSpace(work.id)
    const deleted = e.drainChanges()
    expect(deleted.deletedFolderIds).toEqual([f.id])
    expect(e.activeSpaceId).toBe(space.id)
  })

  it('creates new trails at the bottom when position is bottom', () => {
    const { e, space, a, b, c, topIds } = sample()
    const d = e.createTrail(space.id, null, { position: 'bottom' })
    expect(topIds()).toEqual([`trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`, `trail:${d.id}`])

    const f = e.createFolder(space.id, 'Log')
    const t1 = e.createTrail(space.id, f.id, { position: 'bottom' })
    const t2 = e.createTrail(space.id, f.id, { position: 'bottom' })
    expect(e.trailsInFolder(f.id).map((t) => t.id)).toEqual([t1.id, t2.id])
  })
})

describe('sections (sidebar spaces) & before/after placement', () => {
  function sample() {
    const e = new TrailEngine()
    const space = e.createSpace('Personal')
    const a = e.createTrail(space.id)
    const aRoot = e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createTrail(space.id)
    const bRoot = e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createTrail(space.id)
    const cRoot = e.addNode(c.id, null, 'https://c.com', { focus: true })
    // Top-level order is [c, b, a] (newest first).
    const topIds = () => e.topItems(space.id).map((x) => `${x.kind}:${x.item.id}`)
    const secIds = (sid: string) => e.sectionItems(sid).map((x) => `${x.kind}:${x.item.id}`)
    return { e, space, a, b, c, aRoot, bRoot, cRoot, topIds, secIds }
  }

  it('creates, renames, sets icon, toggles, and reorders sections with before/after', () => {
    const { e, space, a, b, c, topIds } = sample()
    const s1 = e.createSection(space.id, 'Design')
    expect(s1.icon).toBe('')
    expect(topIds()).toEqual([`section:${s1.id}`, `trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`])

    e.renameSection(s1.id, 'Studio')
    e.setSectionIcon(s1.id, '🎨')
    e.toggleSection(s1.id)
    expect(e.sections.get(s1.id)?.name).toBe('Studio')
    expect(e.sections.get(s1.id)?.icon).toBe('🎨')
    expect(e.sections.get(s1.id)?.collapsed).toBe(true)

    // Place section right after trail b
    e.placeSection(s1.id, { kind: 'trail', id: b.id }, 'after')
    expect(topIds()).toEqual([`trail:${c.id}`, `trail:${b.id}`, `section:${s1.id}`, `trail:${a.id}`])

    // Place section right before trail c
    e.placeSection(s1.id, { kind: 'trail', id: c.id }, 'before')
    expect(topIds()).toEqual([`section:${s1.id}`, `trail:${c.id}`, `trail:${b.id}`, `trail:${a.id}`])
  })

  it('places trails and folders before/after siblings at top level, inside folders, and inside sections', () => {
    const { e, space, a, b, c, topIds, secIds } = sample()
    // Reorder top-level trail c right after trail a (to the very end)
    e.placeTrail(c.id, { folderId: null, sectionId: null, ref: { kind: 'trail', id: a.id }, pos: 'after' })
    expect(topIds()).toEqual([`trail:${b.id}`, `trail:${a.id}`, `trail:${c.id}`])

    // Create a section and move a folder + trail inside it
    const sec = e.createSection(space.id, 'Work')
    const f1 = e.createFolder(space.id, 'Docs')
    const f2 = e.createFolder(space.id, 'Specs')

    e.placeFolder(f1.id, { sectionId: sec.id, ref: null })
    e.placeTrail(b.id, { folderId: null, sectionId: sec.id, ref: null })
    e.placeFolder(f2.id, { sectionId: sec.id, ref: { kind: 'folder', id: f1.id }, pos: 'after' })
    expect(secIds(sec.id)).toEqual([`folder:${f1.id}`, `folder:${f2.id}`, `trail:${b.id}`])

    // Move trail b before f2 inside the section
    e.placeTrail(b.id, { folderId: null, sectionId: sec.id, ref: { kind: 'folder', id: f2.id }, pos: 'before' })
    expect(secIds(sec.id)).toEqual([`folder:${f1.id}`, `trail:${b.id}`, `folder:${f2.id}`])

    // Move trail a into f1, then pull f1 out to top level after trail c
    e.placeTrail(a.id, { folderId: f1.id, sectionId: null, ref: null })
    expect(e.trails.get(a.id)?.folderId).toBe(f1.id)
    expect(e.trails.get(a.id)?.sectionId).toBeNull()
    expect(e.sectionOfTrail(e.trails.get(a.id)!)).toBe(sec.id)

    e.placeFolder(f1.id, { sectionId: null, ref: { kind: 'trail', id: c.id }, pos: 'after' })
    expect(e.folders.get(f1.id)?.sectionId).toBeNull()
    expect(topIds()).toEqual([`section:${sec.id}`, `trail:${c.id}`, `folder:${f1.id}`])
    expect(e.sectionOfTrail(e.trails.get(a.id)!)).toBeNull()
  })

  it('selecting a node inside a collapsed folder inside a collapsed section expands both', () => {
    const { e, space, a, aRoot } = sample()
    const sec = e.createSection(space.id, 'Deep')
    const f = e.createFolder(space.id, 'Inner', sec.id)
    e.placeTrail(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.setFolderCollapsed(f.id, true)
    e.setSectionCollapsed(sec.id, true)

    e.select(aRoot.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(false)
    expect(e.sections.get(sec.id)?.collapsed).toBe(false)
  })

  it('ungroupSection lifts its folders and direct trails to top level where the section stood', () => {
    const { e, space, a, b, c, topIds } = sample()
    const sec = e.createSectionWith({ trailId: b.id }, 'Group')!
    const f = e.createFolder(space.id, 'Nested', sec.id)
    e.placeTrail(a.id, { folderId: f.id, sectionId: null, ref: null })
    expect(topIds()).toEqual([`trail:${c.id}`, `section:${sec.id}`])

    e.ungroupSection(sec.id)
    expect(e.sections.has(sec.id)).toBe(false)
    expect(e.folders.get(f.id)?.sectionId).toBeNull()
    expect(e.trails.get(b.id)?.sectionId).toBeNull()
    expect(e.trails.get(a.id)?.folderId).toBe(f.id)
    expect(topIds()).toEqual([`trail:${c.id}`, `folder:${f.id}`, `trail:${b.id}`])
  })

  it('closeSection and undoClose remove and restore the section, its folders, and all trails', () => {
    const { e, space, a, b, c, aRoot } = sample()
    const sec = e.createSectionWith({ trailId: b.id }, 'Launch')!
    const f = e.createFolder(space.id, 'Docs', sec.id)
    e.placeTrail(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.select(aRoot.id)

    const removed = e.closeSection(sec.id)
    expect(removed).toHaveLength(2)
    expect(e.sections.has(sec.id)).toBe(false)
    expect(e.folders.has(f.id)).toBe(false)
    expect(e.trails.has(a.id)).toBe(false)
    expect(e.trails.has(b.id)).toBe(false)
    expect(e.currentTrailId).toBe(c.id)

    expect(e.undoClose()).toBe(aRoot.id)
    expect(e.sections.has(sec.id)).toBe(true)
    expect(e.folders.get(f.id)?.sectionId).toBe(sec.id)
    expect(e.trails.get(b.id)?.sectionId).toBe(sec.id)
    expect(e.trails.get(a.id)?.folderId).toBe(f.id)
    expect(e.currentNode?.id).toBe(aRoot.id)
  })

  it('moves a section with its folders and trails to another profile and cleans up on deleteSpace', () => {
    const { e, space, a, b, c, aRoot } = sample()
    const work = e.createSpace('Work')
    const sec = e.createSectionWith({ trailId: b.id }, 'Habits')!
    const f = e.createFolder(space.id, 'Daily', sec.id)
    e.placeTrail(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.select(aRoot.id)

    e.moveSection(sec.id, work.id)
    expect(e.sections.get(sec.id)?.spaceId).toBe(work.id)
    expect(e.folders.get(f.id)?.spaceId).toBe(work.id)
    expect(e.folders.get(f.id)?.sectionId).toBe(sec.id)
    expect(e.trails.get(b.id)?.spaceId).toBe(work.id)
    expect(e.trails.get(b.id)?.sectionId).toBe(sec.id)
    expect(e.trails.get(a.id)?.spaceId).toBe(work.id)
    expect(e.trails.get(a.id)?.folderId).toBe(f.id)
    expect(e.currentTrailId).toBe(c.id)

    const changed = e.drainChanges()
    expect(changed.sections.some((x) => x.id === sec.id)).toBe(true)

    e.deleteSpace(work.id)
    const deleted = e.drainChanges()
    expect(deleted.deletedSectionIds).toEqual([sec.id])
    expect(deleted.deletedFolderIds).toEqual([f.id])
    expect(e.activeSpaceId).toBe(space.id)
  })

  it('collapseOtherSections collapses sibling spaces in the same profile only and supports default icon', () => {
    const { e, space, a } = sample()
    const otherProfile = e.createSpace('Work')
    const s1 = e.createSection(space.id, 'One', '🚀')
    const s2 = e.createSectionWith({ trailId: a.id }, 'Two', 'icon:code')!
    const sOther = e.createSection(otherProfile.id, 'External')

    expect(s1.icon).toBe('🚀')
    expect(s2.icon).toBe('icon:code')
    expect(s1.collapsed).toBe(false)
    expect(s2.collapsed).toBe(false)
    expect(sOther.collapsed).toBe(false)

    e.collapseOtherSections(space.id, s2.id)
    expect(e.sections.get(s1.id)?.collapsed).toBe(true)
    expect(e.sections.get(s2.id)?.collapsed).toBe(false)
    expect(e.sections.get(sOther.id)?.collapsed).toBe(false)
  })
})

describe('pinned favorite tabs', () => {
  it('creates, updates, renames, resets, reorders, moves, and deletes pins with persistence tracking', () => {
    const e = new TrailEngine()
    const personal = e.createSpace('Personal')
    const work = e.createSpace('Work')

    const mail = e.createPin(personal.id, 'https://mail.google.com', { title: 'Gmail' })
    const gh = e.createPin(personal.id, 'https://github.com', { title: 'GitHub' })
    const chat = e.createPin(personal.id, 'https://web.whatsapp.com', { title: 'WhatsApp', beforePinId: gh.id })
    expect(e.pinsInSpace(personal.id).map((p) => p.id)).toEqual([mail.id, chat.id, gh.id])

    // Navigating away updates url without overwriting pinnedUrl; resetPin restores pinnedUrl
    e.updatePin(gh.id, { url: 'https://github.com/notifications', title: 'Notifications' })
    expect(e.pins.get(gh.id)?.pinnedUrl).toBe('https://github.com')
    expect(e.pins.get(gh.id)?.url).toBe('https://github.com/notifications')
    expect(e.pins.get(gh.id)?.title).toBe('Notifications')
    e.resetPin(gh.id)
    expect(e.pins.get(gh.id)?.url).toBe('https://github.com')

    // Custom rename sticks across page title updates
    e.renamePin(gh.id, 'GH')
    e.updatePin(gh.id, { title: 'Some Repo' })
    expect(e.pins.get(gh.id)?.title).toBe('GH')

    // Change pinned home URL
    e.setPinUrl(mail.id, 'https://app.fastmail.com')
    expect(e.pins.get(mail.id)?.pinnedUrl).toBe('https://app.fastmail.com')
    expect(e.pins.get(mail.id)?.url).toBe('https://app.fastmail.com')

    // Reorder & move across profiles
    e.reorderPin(gh.id, mail.id)
    expect(e.pinsInSpace(personal.id).map((p) => p.id)).toEqual([gh.id, mail.id, chat.id])

    e.movePin(chat.id, work.id)
    expect(e.pinsInSpace(personal.id).map((p) => p.id)).toEqual([gh.id, mail.id])
    expect(e.pinsInSpace(work.id).map((p) => p.id)).toEqual([chat.id])

    const created = e.drainChanges()
    expect(created.pins.map((p) => p.id).sort()).toEqual([mail.id, gh.id, chat.id].sort())

    // Deleting a profile removes its pins cleanly
    e.deleteSpace(work.id)
    const deleted = e.drainChanges()
    expect(deleted.deletedPinIds).toEqual([chat.id])
    expect(e.pins.has(chat.id)).toBe(false)

    // Removing a pin directly reports deletion
    e.removePin(mail.id)
    expect(e.drainChanges().deletedPinIds).toEqual([mail.id])
  })

  it('cycles once per trail, wraps through pins and stays in the active profile', () => {
    const { e, trail, sencha } = teaTrail()
    const space = e.activeSpace
    const pin = e.createPin(space.id, 'https://mail.com')
    e.createPin(e.createSpace('Work').id, 'https://work.com')
    const next = e.createTrail(space.id, null, { position: 'bottom' })
    e.addNode(next.id, null, 'https://b.com', { focus: true })
    expect(e.adjacentTab(null, 1)?.id).toBe(pin.id)
    expect(e.adjacentTab(null, -1)?.id).toBe(trail.id)
    expect(e.adjacentTab(pin.id, -1)?.id).toBe(next.id)
    expect(e.adjacentTab(pin.id, 1)?.id).toBe(trail.id)
    e.select(sencha.id)
    expect(e.adjacentTab(null, 1)?.id).toBe(next.id)
    expect(e.adjacentTab(null, -1)?.id).toBe(pin.id)
  })

  it('skips empty trails and avoids reselecting the only tab', () => {
    const { e, trail } = setup()
    expect(e.adjacentTab(null, 1)).toBeUndefined()
    e.addNode(trail.id, null, 'https://a.com', { focus: true })
    expect(e.adjacentTab(null, -1)).toBeUndefined()
    const pin = e.createPin(e.activeSpace.id, 'https://mail.com')
    e.createTrail(e.activeSpace.id)
    expect(e.adjacentTab(null, 1)?.id).toBe(pin.id)
    expect(e.adjacentTab(null, -1)?.id).toBe(trail.id)
  })

  it('orders ⌘-number tabs as pins, then trails in sidebar order, skipping empty trails', () => {
    const { e, trail } = setup()
    const space = e.activeSpace
    e.addNode(trail.id, null, 'https://a.com', { focus: true })
    const pin = e.createPin(space.id, 'https://mail.com')
    const f = e.createFolder(space.id, 'Research')
    const inFolder = e.createTrail(space.id, f.id)
    e.addNode(inFolder.id, null, 'https://b.com', { focus: true })
    e.createTrail(space.id) // empty, skipped
    const ids = e.tabOrder(space.id).map((x) => x.id)
    expect(ids[0]).toBe(pin.id)
    expect(ids).toHaveLength(3)
    expect(new Set(ids.slice(1))).toEqual(new Set([trail.id, inFolder.id]))
  })
})
