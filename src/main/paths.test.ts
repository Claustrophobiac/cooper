import { describe, expect, it } from 'vitest'
import { PathEngine } from './paths'

function setup() {
  let t = 1000
  let id = 0
  const e = new PathEngine(undefined, () => ++t, () => `id${++id}`)
  const space = e.ensureSpace()
  const path = e.createPath(space.id)
  return { e, path }
}

/** Google → Green Tea → Matcha → Sencha, like the reference screenshot. */
function teaPath() {
  const { e, path } = setup()
  const google = e.addNode(path.id, null, 'https://google.com/search?q=green+tea', { focus: true })
  const tea = e.addNode(path.id, google.id, 'https://en.wikipedia.org/wiki/Green_tea', { focus: true })
  const matcha = e.addNode(path.id, tea.id, 'https://en.wikipedia.org/wiki/Matcha', { focus: true })
  const sencha = e.addNode(path.id, matcha.id, 'https://en.wikipedia.org/wiki/Sencha', { focus: true })
  return { e, path, google, tea, matcha, sencha }
}

describe('PathEngine', () => {
  it('builds a tree as you click through pages', () => {
    const { e, path, tea, matcha } = teaPath()
    expect(e.pathNodes(path.id)).toHaveLength(4)
    expect(e.children(tea.id, path.id).map((n) => n.id)).toEqual([matcha.id])
  })

  it('auto-titles the path from its first page until renamed', () => {
    const { e, path, google, tea } = teaPath()
    e.updateNode(google.id, { title: 'Japanese Green Teas' })
    e.updateNode(tea.id, { title: 'Japanese Green Tea' })
    expect(path.title).toBe('Japanese Green Teas')
    e.renamePath(path.id, 'Tea research')
    e.updateNode(google.id, { title: 'Something else' })
    expect(path.title).toBe('Tea research')
    e.renamePath(path.id, '')
    expect(path.title).toBe('Something else')
  })

  it('selecting the parent preserves the child', () => {
    const { e, matcha, path } = teaPath()
    e.select(matcha.id)
    expect(e.pathNodes(path.id)).toHaveLength(4)
  })

  it('selecting an ancestor then clicking elsewhere makes a sibling branch', () => {
    const { e, path, tea, matcha } = teaPath()
    e.select(tea.id)
    const gyokuro = e.addNode(path.id, tea.id, 'https://en.wikipedia.org/wiki/Gyokuro', { focus: true })
    expect(e.children(tea.id, path.id).map((n) => n.id)).toEqual([matcha.id, gyokuro.id])
  })

  it('background nodes do not steal focus', () => {
    const { e, path, sencha } = teaPath()
    e.addNode(path.id, sencha.id, 'https://x/bg', { focus: false })
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('closing a page hands its place to its oldest child', () => {
    const { e, path, google, tea, matcha, sencha } = teaPath()
    const genmaicha = e.addNode(path.id, tea.id, 'https://en.wikipedia.org/wiki/Genmaicha', { focus: false })
    e.closeNode(tea.id, 'page')
    expect(e.node(tea.id)).toBeUndefined()
    expect(e.node(matcha.id)?.parentId).toBe(google.id)
    expect(e.node(genmaicha.id)?.parentId).toBe(matcha.id)
    expect(e.node(sencha.id)?.parentId).toBe(matcha.id)
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('closing the top page keeps the path and makes the next page its top', () => {
    const { e, path, google, tea } = teaPath()
    e.select(google.id)
    e.closeNode(google.id, 'page')
    expect(e.paths.has(path.id)).toBe(true)
    expect(e.children(null, path.id).map((n) => n.id)).toEqual([tea.id])
    expect(e.currentNode?.id).toBe(tea.id)
    expect(e.paths.get(path.id)?.title).toBe(tea.title)
  })

  it('closing the current page moves to its parent', () => {
    const { e, matcha, sencha } = teaPath()
    e.closeNode(sencha.id, 'page')
    expect(e.currentNode?.id).toBe(matcha.id)
  })

  it('closing a branch removes the node and everything under it', () => {
    const { e, path, google, tea } = teaPath()
    e.closeNode(tea.id, 'branch')
    expect(e.pathNodes(path.id).map((n) => n.id)).toEqual([google.id])
    expect(e.currentNode?.id).toBe(google.id)
  })

  it('undo restores a closed branch and the current page', () => {
    const { e, path, tea, sencha } = teaPath()
    e.closeNode(tea.id, 'branch')
    expect(e.undoClose()).toBe(sencha.id)
    expect(e.pathNodes(path.id)).toHaveLength(4)
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('undo restores the hand-over to the old parents', () => {
    const { e, path, google, tea, matcha } = teaPath()
    const genmaicha = e.addNode(path.id, tea.id, 'https://en.wikipedia.org/wiki/Genmaicha', { focus: false })
    e.closeNode(google.id, 'page')
    e.closeNode(tea.id, 'page')
    e.undoClose()
    e.undoClose()
    expect(e.node(tea.id)?.parentId).toBe(google.id)
    expect(e.node(matcha.id)?.parentId).toBe(tea.id)
    expect(e.node(genmaicha.id)?.parentId).toBe(tea.id)
    expect(e.children(null, path.id).map((n) => n.id)).toEqual([google.id])
  })

  it('closing and undoing a whole path', () => {
    const { e, path } = teaPath()
    e.closePath(path.id)
    expect(e.paths.size).toBe(0)
    expect(e.nodes.size).toBe(0)
    e.undoClose()
    expect(e.paths.size).toBe(1)
    expect(e.nodes.size).toBe(4)
    expect(e.currentPathId).toBe(path.id)
  })

  it('reports dirty rows and deletions for persistence', () => {
    const { e, tea } = teaPath()
    e.drainChanges()
    e.closeNode(tea.id, 'branch')
    const c = e.drainChanges()
    expect(c.deletedNodeIds).toHaveLength(3)
    expect(e.drainChanges().deletedNodeIds).toHaveLength(0)
  })
  describe('detours', () => {
    it('keeps the original row while signing in, then becomes the landing page', () => {
      const { e, path } = setup()
      const login = e.addNode(path.id, null, 'https://example.com/login', { focus: true })
      e.updateNode(login.id, { title: 'Log in or sign up', favicon: 'a.png' })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin', title: 'Sign in', favicon: 'g.png' })
      expect(e.node(login.id)).toMatchObject({ url: 'https://accounts.google.com/signin', title: 'Log in or sign up', favicon: 'a.png' })
      e.updateNode(login.id, { url: 'https://app.example.com/dashboard' })
      e.endDetour(login.id)
      e.updateNode(login.id, { title: 'Example' })
      expect(e.node(login.id)).toMatchObject({ url: 'https://app.example.com/dashboard', title: 'Example' })
      expect(e.pathNodes(path.id)).toHaveLength(1)
    })

    it('reverts to the original page when abandoned', () => {
      const { e, path } = setup()
      const login = e.addNode(path.id, null, 'https://example.com/login', { focus: true })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin' })
      expect(e.revertDetour(login.id)).toBe('https://example.com/login')
      expect(e.node(login.id)?.url).toBe('https://example.com/login')
      expect(e.inDetour(login.id)).toBe(false)
    })

    it('closing mid-flow and undoing restores the original page', () => {
      const { e, path } = setup()
      const home = e.addNode(path.id, null, 'https://example.com/', { focus: true })
      const login = e.addNode(path.id, home.id, 'https://example.com/login', { focus: true })
      e.startDetour(login.id)
      e.updateNode(login.id, { url: 'https://accounts.google.com/signin' })
      e.closeNode(login.id, 'branch')
      e.undoClose()
      expect(e.node(login.id)?.url).toBe('https://example.com/login')
    })
  })

  describe('spaces', () => {
    it('each space remembers its own current path', () => {
      const { e, path } = setup()
      const home = e.activeSpace
      e.addNode(path.id, null, 'https://a.com', { focus: true })
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      expect(e.currentPathId).toBeNull()
      const wt = e.createPath(work.id)
      expect(e.activeSpaceId).toBe(work.id)
      e.switchSpace(home.id)
      expect(e.currentPathId).toBe(path.id)
      e.switchSpace(work.id)
      expect(e.currentPathId).toBe(wt.id)
    })

    it('selecting a node in another space switches to that space', () => {
      const { e, path } = setup()
      const n = e.addNode(path.id, null, 'https://a.com', { focus: true })
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      e.select(n.id)
      expect(e.activeSpaceId).toBe(path.spaceId)
    })

    it('cycles hues and orders new spaces last', () => {
      const { e } = setup()
      const b = e.createSpace('B')
      const c = e.createSpace('C')
      expect(e.orderedSpaces().map((s) => s.name)).toEqual(['Personal', 'B', 'C'])
      expect(b.hue).not.toBe(c.hue)
    })

    it('moving the current path away keeps you in your space', () => {
      const { e, path } = setup()
      const other = e.createPath(path.spaceId)
      e.addNode(other.id, null, 'https://b.com', { focus: false })
      e.selectPath(path.id)
      const work = e.createSpace('Work')
      e.movePath(path.id, work.id)
      expect(e.activeSpaceId).toBe(other.spaceId)
      expect(e.currentPathId).toBe(other.id)
      e.switchSpace(work.id)
      expect(e.currentPathId).toBe(path.id)
    })

    it('deleting a space removes its paths and moves to a neighbour', () => {
      const { e, path } = setup()
      e.addNode(path.id, null, 'https://a.com', { focus: true })
      const home = e.activeSpace
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      const wt = e.createPath(work.id)
      const n = e.addNode(wt.id, null, 'https://w.com', { focus: true })
      expect(e.deleteSpace(work.id)).toEqual([n.id])
      expect(e.paths.has(wt.id)).toBe(false)
      expect(e.activeSpaceId).toBe(home.id)
      expect(e.currentPathId).toBe(path.id)
      expect(e.drainChanges().deletedSpaceIds).toEqual([work.id])
    })

    it('refuses to delete the last space', () => {
      const { e } = setup()
      expect(e.deleteSpace(e.activeSpace.id)).toEqual([])
      expect(e.spaces.size).toBe(1)
    })

    it('undo of a path closed in another space brings you back there', () => {
      const { e, path } = setup()
      e.addNode(path.id, null, 'https://a.com', { focus: true })
      e.closePath(path.id)
      const work = e.createSpace('Work')
      e.switchSpace(work.id)
      e.undoClose()
      expect(e.activeSpaceId).toBe(path.spaceId)
    })
  })
})

describe('closing an empty path', () => {
  it('leaves nothing to undo', () => {
    const { e, path } = setup()
    e.closePath(path.id)
    expect(e.paths.has(path.id)).toBe(false)
    expect(e.canUndoClose).toBe(false)
  })
})

describe('path order', () => {
  it('using a path does not move it', () => {
    const { e, path: first } = setup()
    const a = e.addNode(first.id, null, 'https://a.com', { focus: true })
    const second = e.createPath(e.activeSpaceId!)
    e.addNode(second.id, null, 'https://b.com', { focus: true })
    e.select(a.id)
    expect(e.pathsInSpace(e.activeSpaceId!).map((t) => t.id)).toEqual([second.id, first.id])
  })

  it('after closing a path, falls back to the most recently used one', () => {
    const { e, path: first } = setup()
    const a = e.addNode(first.id, null, 'https://a.com', { focus: true })
    const second = e.createPath(e.activeSpaceId!)
    e.addNode(second.id, null, 'https://b.com', { focus: true })
    const third = e.createPath(e.activeSpaceId!)
    e.addNode(third.id, null, 'https://c.com', { focus: true })
    e.select(a.id)
    e.select(e.children(null, third.id)[0].id)
    e.closePath(third.id)
    expect(e.currentPathId).toBe(first.id)
  })
})

describe('moving pages', () => {
  function twoPaths() {
    const { e, google, tea, matcha, sencha, path } = teaPath()
    const other = e.createPath(e.activeSpaceId!)
    const coffee = e.addNode(other.id, null, 'https://en.wikipedia.org/wiki/Coffee', { focus: true })
    return { e, path, google, tea, matcha, sencha, other, coffee }
  }

  it('moves a page and its branch under a page in another path', () => {
    const { e, path, google, tea, matcha, sencha, other, coffee } = twoPaths()
    expect(e.moveNode(tea.id, coffee.id)).toBe(true)
    expect(e.node(tea.id)).toMatchObject({ parentId: coffee.id, pathId: other.id })
    expect(e.node(matcha.id)?.pathId).toBe(other.id)
    expect(e.node(sencha.id)?.pathId).toBe(other.id)
    expect(e.pathNodes(path.id).map((n) => n.id)).toEqual([google.id])
  })

  it('moves within a path', () => {
    const { e, google, tea, sencha } = teaPath()
    e.moveNode(sencha.id, tea.id)
    expect(e.node(sencha.id)?.parentId).toBe(tea.id)
    e.moveNode(sencha.id, google.id)
    expect(e.node(sencha.id)?.parentId).toBe(google.id)
  })

  it('refuses to move a page under itself or its own branch', () => {
    const { e, tea, sencha } = teaPath()
    expect(e.moveNode(tea.id, sencha.id)).toBe(false)
    expect(e.moveNode(tea.id, tea.id)).toBe(false)
    expect(e.node(tea.id)?.parentId).not.toBe(sencha.id)
  })

  it('moving the page on screen keeps it on screen in its new path', () => {
    const { e, path, google, sencha, other, coffee } = twoPaths()
    e.select(sencha.id)
    e.moveNode(sencha.id, coffee.id)
    expect(e.currentPathId).toBe(other.id)
    expect(e.currentNode?.id).toBe(sencha.id)
    expect(e.paths.get(path.id)?.currentNodeId).not.toBe(sencha.id)
    expect(e.node(e.paths.get(path.id)!.currentNodeId!)).toBeDefined()
    void google
  })

  it('a page dropped on no page becomes its own path', () => {
    const { e, path, tea, matcha } = teaPath()
    expect(e.moveNode(tea.id, null)).toBe(true)
    const t = e.paths.get(e.node(tea.id)!.pathId)!
    expect(t.id).not.toBe(path.id)
    expect(e.node(tea.id)?.parentId).toBeNull()
    expect(e.node(matcha.id)?.pathId).toBe(t.id)
    expect(t.title).toBe(tea.title)
  })

  it('moving the last pages out of a path removes the empty path', () => {
    const { e, path, google, coffee } = twoPaths()
    e.moveNode(google.id, coffee.id)
    expect(e.paths.has(path.id)).toBe(false)
    expect(e.drainChanges().deletedPathIds).toContain(path.id)
  })
})

describe('reordering paths', () => {
  function three() {
    const { e, path: a } = setup()
    e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createPath(e.activeSpaceId!)
    e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createPath(e.activeSpaceId!)
    e.addNode(c.id, null, 'https://c.com', { focus: true })
    const ids = () => e.pathsInSpace(e.activeSpaceId!).map((t) => t.id)
    return { e, a, b, c, ids }
  }

  it('new paths go on top', () => {
    const { a, b, c, ids } = three()
    expect(ids()).toEqual([c.id, b.id, a.id])
  })

  it('moves a path before another, or to the end', () => {
    const { e, a, b, c, ids } = three()
    e.reorderPath(a.id, c.id)
    expect(ids()).toEqual([a.id, c.id, b.id])
    e.reorderPath(a.id, null)
    expect(ids()).toEqual([c.id, b.id, a.id])
    e.reorderPath(c.id, a.id)
    expect(ids()).toEqual([b.id, c.id, a.id])
  })

  it('persists the new order', () => {
    const { e, a, c } = three()
    e.drainChanges()
    const before = new Map([...e.paths.values()].map((t) => [t.id, t.order]))
    e.reorderPath(a.id, c.id)
    const saved = new Map(e.drainChanges().paths.map((t) => [t.id, t.order]))
    // Every path whose position value changed is written out.
    for (const t of e.paths.values()) if (t.order !== before.get(t.id)) expect(saved.get(t.id)).toBe(t.order)
    expect(saved.size).toBeGreaterThan(0)
  })

  it('a page pulled out becomes a path where it was dropped', () => {
    const { e, a, b, c, ids } = three()
    const child = e.addNode(c.id, e.children(null, c.id)[0].id, 'https://c.com/x', { focus: true })
    e.moveNode(child.id, null, a.id)
    const t = e.node(child.id)!.pathId
    expect(ids()).toEqual([c.id, b.id, t, a.id])
  })

  it('a path moved to another space goes on top there', () => {
    const { e, a } = three()
    const work = e.createSpace('Work')
    const w = e.createPath(work.id)
    e.movePath(a.id, work.id)
    expect(e.pathsInSpace(work.id).map((t) => t.id)).toEqual([a.id, w.id])
  })

  it('afterPathId finds the next path or null at the end', () => {
    const { e, a, b, c } = three()
    expect(e.afterPathId(c.id)).toBe(b.id)
    expect(e.afterPathId(b.id)).toBe(a.id)
    expect(e.afterPathId(a.id)).toBeNull()
    expect(e.afterPathId('missing')).toBeNull()
  })

  it('duplicating a top page opens a new path right below it', () => {
    const { e, a, b, c, ids } = three()
    const bRoot = e.children(null, b.id)[0]
    e.updateNode(bRoot.id, { title: 'B Page', favicon: 'b.ico' })
    const copy = e.duplicateNode(bRoot.id)!
    expect(copy.pathId).not.toBe(b.id)
    expect(copy.parentId).toBeNull()
    expect(copy).toMatchObject({ url: 'https://b.com', title: 'B Page', favicon: 'b.ico' })
    expect(ids()).toEqual([c.id, b.id, copy.pathId, a.id])
    expect(e.currentNode?.id).toBe(copy.id)
    expect(e.paths.get(copy.pathId)?.title).toBe('B Page')
  })

  it('duplicating the last path places the copy at the end', () => {
    const { e, a, b, c, ids } = three()
    const aRoot = e.children(null, a.id)[0]
    const copy = e.duplicateNode(aRoot.id)!
    expect(ids()).toEqual([c.id, b.id, a.id, copy.pathId])
  })

  it('duplicating a child page adds a sibling under the same parent', () => {
    const { e, path, tea, matcha } = teaPath()
    e.updateNode(matcha.id, { title: 'Matcha', favicon: 'm.ico' })
    const copy = e.duplicateNode(matcha.id)!
    expect(copy.pathId).toBe(path.id)
    expect(copy.parentId).toBe(tea.id)
    expect(copy).toMatchObject({ url: matcha.url, title: 'Matcha', favicon: 'm.ico' })
    expect(e.children(tea.id, path.id).map((n) => n.id)).toEqual([matcha.id, copy.id])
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
    const e = new PathEngine(undefined, () => ++t, () => `id${++id}`)
    const space = e.ensureSpace()
    const a = e.createPath(space.id)
    const aRoot = e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createPath(space.id)
    const bRoot = e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createPath(space.id)
    const cRoot = e.addNode(c.id, null, 'https://c.com', { focus: true })
    const topIds = () => e.topItems(space.id).map((x) => `${x.kind}:${x.item.id}`)
    return { e, space, a, b, c, aRoot, bRoot, cRoot, topIds }
  }

  it('creates, renames, toggles, and orders folders alongside paths', () => {
    const { e, space, a, b, c, topIds } = sample()
    const f = e.createFolder(space.id, 'Research')
    expect(f.name).toBe('Research')
    expect(f.collapsed).toBe(false)
    expect(topIds()).toEqual([`folder:${f.id}`, `path:${c.id}`, `path:${b.id}`, `path:${a.id}`])

    e.renameFolder(f.id, '  Tea Notes  ')
    expect(e.folders.get(f.id)?.name).toBe('Tea Notes')
    e.renameFolder(f.id, '   ') // blank keeps current name
    expect(e.folders.get(f.id)?.name).toBe('Tea Notes')

    expect(f.icon).toBe('')
    e.setFolderIcon(f.id, '🍵')
    expect(e.folders.get(f.id)?.icon).toBe('🍵')

    e.toggleFolder(f.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(true)

    e.reorderFolder(f.id, { kind: 'path', id: a.id })
    expect(topIds()).toEqual([`path:${c.id}`, `path:${b.id}`, `folder:${f.id}`, `path:${a.id}`])
    e.reorderFolder(f.id, null)
    expect(topIds()).toEqual([`path:${c.id}`, `path:${b.id}`, `path:${a.id}`, `folder:${f.id}`])
  })

  it('createFolderWithPath places the folder where the path stood', () => {
    const { e, a, b, c, topIds } = sample()
    const f = e.createFolderWithPath(b.id, 'Docs')!
    expect(topIds()).toEqual([`path:${c.id}`, `folder:${f.id}`, `path:${a.id}`])
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([b.id])
    expect(e.paths.get(b.id)?.folderId).toBe(f.id)
  })

  it('moves paths into, within, and out of folders', () => {
    const { e, space, a, b, c, topIds } = sample()
    const f = e.createFolder(space.id, 'Work')
    e.movePathToFolder(a.id, f.id, null)
    e.movePathToFolder(b.id, f.id, null)
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([a.id, b.id])

    // Reorder inside folder
    e.reorderPath(b.id, a.id)
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([b.id, a.id])

    // Pull out before c
    e.movePathToFolder(b.id, null, { kind: 'path', id: c.id })
    expect(e.paths.get(b.id)?.folderId).toBeNull()
    expect(topIds()).toEqual([`folder:${f.id}`, `path:${b.id}`, `path:${c.id}`])
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([a.id])
  })

  it('pulls a nested page into a folder or before a folder as a new path', () => {
    const { e, space, c, cRoot, topIds } = sample()
    const f = e.createFolder(space.id, 'Saved')
    const child1 = e.addNode(c.id, cRoot.id, 'https://c.com/1', { focus: false })
    const child2 = e.addNode(c.id, cRoot.id, 'https://c.com/2', { focus: false })

    expect(e.moveNode(child1.id, null, null, { folderId: f.id })).toBe(true)
    const t1 = e.node(child1.id)!.pathId
    expect(e.paths.get(t1)?.folderId).toBe(f.id)
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([t1])

    expect(e.moveNode(child2.id, null, null, { beforeFolderId: f.id })).toBe(true)
    const t2 = e.node(child2.id)!.pathId
    expect(e.paths.get(t2)?.folderId).toBeNull()
    expect(topIds()[0]).toBe(`path:${t2}`)
    expect(topIds()[1]).toBe(`folder:${f.id}`)
  })

  it('duplicating a top page inside a folder keeps the copy right below it in the same folder', () => {
    const { e, space, a, b, aRoot } = sample()
    const f = e.createFolder(space.id, 'Tea')
    e.movePathToFolder(a.id, f.id, null)
    e.movePathToFolder(b.id, f.id, null)
    const copy = e.duplicateNode(aRoot.id)!
    expect(e.paths.get(copy.pathId)?.folderId).toBe(f.id)
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([a.id, copy.pathId, b.id])
  })

  it('selecting a node inside a collapsed folder expands that folder', () => {
    const { e, space, a, aRoot } = sample()
    const f = e.createFolder(space.id, 'Archive')
    e.movePathToFolder(a.id, f.id, null)
    e.setFolderCollapsed(f.id, true)
    expect(e.folders.get(f.id)?.collapsed).toBe(true)
    e.select(aRoot.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(false)
  })

  it('ungroupFolder puts paths back at top level right where the folder stood', () => {
    const { e, a, b, c, topIds } = sample()
    const f = e.createFolderWithPath(b.id, 'Group')!
    e.movePathToFolder(a.id, f.id, null)
    expect(topIds()).toEqual([`path:${c.id}`, `folder:${f.id}`])
    e.ungroupFolder(f.id)
    expect(e.folders.has(f.id)).toBe(false)
    expect(topIds()).toEqual([`path:${c.id}`, `path:${b.id}`, `path:${a.id}`])
    expect(e.paths.get(b.id)?.folderId).toBeNull()
    expect(e.paths.get(a.id)?.folderId).toBeNull()
  })

  it('closeFolder and undoClose remove and restore the folder and all its paths together', () => {
    const { e, a, b, c, bRoot } = sample()
    const f = e.createFolderWithPath(b.id, 'Project')!
    e.movePathToFolder(a.id, f.id, null)
    e.select(bRoot.id)

    const removed = e.closeFolder(f.id)
    expect(removed).toHaveLength(2)
    expect(e.folders.has(f.id)).toBe(false)
    expect(e.paths.has(a.id)).toBe(false)
    expect(e.paths.has(b.id)).toBe(false)
    expect(e.currentPathId).toBe(c.id)

    expect(e.undoClose()).toBe(bRoot.id)
    expect(e.folders.has(f.id)).toBe(true)
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([b.id, a.id])
    expect(e.currentNode?.id).toBe(bRoot.id)
  })

  it('undoing a closed path whose folder was deleted restores it at top level', () => {
    const { e, a } = sample()
    const f = e.createFolderWithPath(a.id, 'Temp')!
    e.closePath(a.id)
    e.closeFolder(f.id) // empty folder: quiet delete, doesn't push undo
    e.undoClose()
    expect(e.paths.get(a.id)?.folderId).toBeNull()
  })

  it('moving a folder to another profile moves its paths; moving a single path clears folderId', () => {
    const { e, space, a, b, c, bRoot } = sample()
    const work = e.createSpace('Work')
    const f = e.createFolderWithPath(b.id, 'Client')!
    e.movePathToFolder(a.id, f.id, null)
    e.select(bRoot.id)

    // Move single path out of folder to another profile
    e.movePath(a.id, work.id)
    expect(e.paths.get(a.id)?.spaceId).toBe(work.id)
    expect(e.paths.get(a.id)?.folderId).toBeNull()

    // Move remaining folder to another profile
    e.moveFolder(f.id, work.id)
    expect(e.folders.get(f.id)?.spaceId).toBe(work.id)
    expect(e.paths.get(b.id)?.spaceId).toBe(work.id)
    expect(e.paths.get(b.id)?.folderId).toBe(f.id)
    expect(e.currentPathId).toBe(c.id)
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

  it('creates new paths at the bottom when position is bottom', () => {
    const { e, space, a, b, c, topIds } = sample()
    const d = e.createPath(space.id, null, { position: 'bottom' })
    expect(topIds()).toEqual([`path:${c.id}`, `path:${b.id}`, `path:${a.id}`, `path:${d.id}`])

    const f = e.createFolder(space.id, 'Log')
    const t1 = e.createPath(space.id, f.id, { position: 'bottom' })
    const t2 = e.createPath(space.id, f.id, { position: 'bottom' })
    expect(e.pathsInFolder(f.id).map((t) => t.id)).toEqual([t1.id, t2.id])
  })
})

describe('sections (sidebar spaces) & before/after placement', () => {
  function sample() {
    const e = new PathEngine()
    const space = e.createSpace('Personal')
    const a = e.createPath(space.id)
    const aRoot = e.addNode(a.id, null, 'https://a.com', { focus: true })
    const b = e.createPath(space.id)
    const bRoot = e.addNode(b.id, null, 'https://b.com', { focus: true })
    const c = e.createPath(space.id)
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
    expect(topIds()).toEqual([`section:${s1.id}`, `path:${c.id}`, `path:${b.id}`, `path:${a.id}`])

    e.renameSection(s1.id, 'Studio')
    e.setSectionIcon(s1.id, '🎨')
    e.toggleSection(s1.id)
    expect(e.sections.get(s1.id)?.name).toBe('Studio')
    expect(e.sections.get(s1.id)?.icon).toBe('🎨')
    expect(e.sections.get(s1.id)?.collapsed).toBe(true)

    // Place section right after path b
    e.placeSection(s1.id, { kind: 'path', id: b.id }, 'after')
    expect(topIds()).toEqual([`path:${c.id}`, `path:${b.id}`, `section:${s1.id}`, `path:${a.id}`])

    // Place section right before path c
    e.placeSection(s1.id, { kind: 'path', id: c.id }, 'before')
    expect(topIds()).toEqual([`section:${s1.id}`, `path:${c.id}`, `path:${b.id}`, `path:${a.id}`])
  })

  it('places paths and folders before/after siblings at top level, inside folders, and inside sections', () => {
    const { e, space, a, b, c, topIds, secIds } = sample()
    // Reorder top-level path c right after path a (to the very end)
    e.placePath(c.id, { folderId: null, sectionId: null, ref: { kind: 'path', id: a.id }, pos: 'after' })
    expect(topIds()).toEqual([`path:${b.id}`, `path:${a.id}`, `path:${c.id}`])

    // Create a section and move a folder + path inside it
    const sec = e.createSection(space.id, 'Work')
    const f1 = e.createFolder(space.id, 'Docs')
    const f2 = e.createFolder(space.id, 'Specs')

    e.placeFolder(f1.id, { sectionId: sec.id, ref: null })
    e.placePath(b.id, { folderId: null, sectionId: sec.id, ref: null })
    e.placeFolder(f2.id, { sectionId: sec.id, ref: { kind: 'folder', id: f1.id }, pos: 'after' })
    expect(secIds(sec.id)).toEqual([`folder:${f1.id}`, `folder:${f2.id}`, `path:${b.id}`])

    // Move path b before f2 inside the section
    e.placePath(b.id, { folderId: null, sectionId: sec.id, ref: { kind: 'folder', id: f2.id }, pos: 'before' })
    expect(secIds(sec.id)).toEqual([`folder:${f1.id}`, `path:${b.id}`, `folder:${f2.id}`])

    // Move path a into f1, then pull f1 out to top level after path c
    e.placePath(a.id, { folderId: f1.id, sectionId: null, ref: null })
    expect(e.paths.get(a.id)?.folderId).toBe(f1.id)
    expect(e.paths.get(a.id)?.sectionId).toBeNull()
    expect(e.sectionOfPath(e.paths.get(a.id)!)).toBe(sec.id)

    e.placeFolder(f1.id, { sectionId: null, ref: { kind: 'path', id: c.id }, pos: 'after' })
    expect(e.folders.get(f1.id)?.sectionId).toBeNull()
    expect(topIds()).toEqual([`section:${sec.id}`, `path:${c.id}`, `folder:${f1.id}`])
    expect(e.sectionOfPath(e.paths.get(a.id)!)).toBeNull()
  })

  it('selecting a node inside a collapsed folder inside a collapsed section expands both', () => {
    const { e, space, a, aRoot } = sample()
    const sec = e.createSection(space.id, 'Deep')
    const f = e.createFolder(space.id, 'Inner', sec.id)
    e.placePath(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.setFolderCollapsed(f.id, true)
    e.setSectionCollapsed(sec.id, true)

    e.select(aRoot.id)
    expect(e.folders.get(f.id)?.collapsed).toBe(false)
    expect(e.sections.get(sec.id)?.collapsed).toBe(false)
  })

  it('ungroupSection lifts its folders and direct paths to top level where the section stood', () => {
    const { e, space, a, b, c, topIds } = sample()
    const sec = e.createSectionWith({ pathId: b.id }, 'Group')!
    const f = e.createFolder(space.id, 'Nested', sec.id)
    e.placePath(a.id, { folderId: f.id, sectionId: null, ref: null })
    expect(topIds()).toEqual([`path:${c.id}`, `section:${sec.id}`])

    e.ungroupSection(sec.id)
    expect(e.sections.has(sec.id)).toBe(false)
    expect(e.folders.get(f.id)?.sectionId).toBeNull()
    expect(e.paths.get(b.id)?.sectionId).toBeNull()
    expect(e.paths.get(a.id)?.folderId).toBe(f.id)
    expect(topIds()).toEqual([`path:${c.id}`, `folder:${f.id}`, `path:${b.id}`])
  })

  it('undoSection puts an ungrouped Space back where it stood, leaving out what moved on', () => {
    const { e, space, a, b, c, topIds, secIds } = sample()
    const sec = e.createSectionWith({ pathId: b.id }, 'Group')!
    const f = e.createFolder(space.id, 'Nested', sec.id)
    e.placePath(a.id, { folderId: null, sectionId: sec.id, ref: null })
    const before = topIds()
    const inside = secIds(sec.id)
    e.ungroupSection(sec.id)
    expect(e.undoSection(sec.id)).toBe(true)
    expect(topIds()).toEqual(before)
    expect(secIds(sec.id)).toEqual(inside)
    expect(e.undoSection(sec.id)).toBe(false)

    e.ungroupSection(sec.id)
    e.placePath(b.id, { folderId: f.id, sectionId: null, ref: null })
    expect(e.undoSection(sec.id)).toBe(true)
    expect(secIds(sec.id)).toEqual([`folder:${f.id}`, `path:${a.id}`])
    expect(e.paths.get(b.id)?.folderId).toBe(f.id)
    expect(topIds()).toContain(`path:${c.id}`)
  })

  it('undoSection moves a Space back with its place, filing rules and current path', () => {
    const { e, space, b, bRoot, topIds } = sample()
    const sec = e.createSectionWith({ pathId: b.id }, 'Group')!
    const f = e.createFolder(space.id, 'Docs', sec.id)
    f.domains = ['a.com', 'b.com']
    const work = e.createSpace('Work')
    e.createFolder(work.id, 'Taken').domains = ['a.com']
    e.select(bRoot.id)
    const before = topIds()
    e.moveSection(sec.id, work.id)
    expect(f.domains).toEqual(['b.com'])
    expect(e.undoSection(sec.id)).toBe(true)
    expect(topIds()).toEqual(before)
    expect(f.spaceId).toBe(space.id)
    expect(f.domains).toEqual(['a.com', 'b.com'])
    expect(e.currentPathId).toBe(b.id)
    expect(e.sectionsInSpace(work.id)).toEqual([])
  })

  it('undoSection restores a closed Space even after a later close, and an empty one', () => {
    const { e, space, a, b, c } = sample()
    const sec = e.createSectionWith({ pathId: b.id }, 'Launch')!
    e.closeSection(sec.id)
    e.closePath(a.id)
    expect(e.undoSection(sec.id)).toBe(true)
    expect(e.paths.get(b.id)?.sectionId).toBe(sec.id)
    expect(e.currentPathId).toBe(c.id)
    // The later close is still the next thing ⇧⌘T brings back.
    e.undoClose()
    expect(e.paths.has(a.id)).toBe(true)

    const empty = e.createSection(space.id, 'Empty')
    e.closeSection(empty.id)
    expect(e.undoSection(empty.id)).toBe(true)
    expect(e.sections.get(empty.id)?.name).toBe('Empty')

    e.closeSection(sec.id)
    e.undoClose()
    expect(e.undoSection(sec.id)).toBe(false)
  })

  it('closeSection and undoClose remove and restore the section, its folders, and all paths', () => {
    const { e, space, a, b, c, aRoot } = sample()
    const sec = e.createSectionWith({ pathId: b.id }, 'Launch')!
    const f = e.createFolder(space.id, 'Docs', sec.id)
    e.placePath(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.select(aRoot.id)

    const removed = e.closeSection(sec.id)
    expect(removed).toHaveLength(2)
    expect(e.sections.has(sec.id)).toBe(false)
    expect(e.folders.has(f.id)).toBe(false)
    expect(e.paths.has(a.id)).toBe(false)
    expect(e.paths.has(b.id)).toBe(false)
    expect(e.currentPathId).toBe(c.id)

    expect(e.undoClose()).toBe(aRoot.id)
    expect(e.sections.has(sec.id)).toBe(true)
    expect(e.folders.get(f.id)?.sectionId).toBe(sec.id)
    expect(e.paths.get(b.id)?.sectionId).toBe(sec.id)
    expect(e.paths.get(a.id)?.folderId).toBe(f.id)
    expect(e.currentNode?.id).toBe(aRoot.id)
  })

  it('moves a section with its folders and paths to another profile and cleans up on deleteSpace', () => {
    const { e, space, a, b, c, aRoot } = sample()
    const work = e.createSpace('Work')
    const sec = e.createSectionWith({ pathId: b.id }, 'Habits')!
    const f = e.createFolder(space.id, 'Daily', sec.id)
    e.placePath(a.id, { folderId: f.id, sectionId: null, ref: null })
    e.select(aRoot.id)

    e.moveSection(sec.id, work.id)
    expect(e.sections.get(sec.id)?.spaceId).toBe(work.id)
    expect(e.folders.get(f.id)?.spaceId).toBe(work.id)
    expect(e.folders.get(f.id)?.sectionId).toBe(sec.id)
    expect(e.paths.get(b.id)?.spaceId).toBe(work.id)
    expect(e.paths.get(b.id)?.sectionId).toBe(sec.id)
    expect(e.paths.get(a.id)?.spaceId).toBe(work.id)
    expect(e.paths.get(a.id)?.folderId).toBe(f.id)
    expect(e.currentPathId).toBe(c.id)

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
    const s2 = e.createSectionWith({ pathId: a.id }, 'Two', 'icon:code')!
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
    const e = new PathEngine()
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

  it('orders ⌘-number tabs as pins, then paths in sidebar order, skipping empty paths', () => {
    const { e, path } = setup()
    const space = e.activeSpace
    e.addNode(path.id, null, 'https://a.com', { focus: true })
    const pin = e.createPin(space.id, 'https://mail.com')
    const f = e.createFolder(space.id, 'Research')
    const inFolder = e.createPath(space.id, f.id)
    e.addNode(inFolder.id, null, 'https://b.com', { focus: true })
    e.createPath(space.id) // empty, skipped
    const ids = e.tabOrder(space.id).map((x) => x.id)
    expect(ids[0]).toBe(pin.id)
    expect(ids).toHaveLength(3)
    expect(new Set(ids.slice(1))).toEqual(new Set([path.id, inFolder.id]))
  })

  it('closes folders and tabs once, preserving spaces and restoring everything together', () => {
    const { e, path, tea, google, matcha } = teaPath()
    const space = e.createSection(e.activeSpace.id)
    const folder = e.createFolder(e.activeSpace.id, 'Reading', space.id)
    const empty = e.createFolder(e.activeSpace.id, 'Empty', space.id)
    const inside = e.createPath(e.activeSpace.id, folder.id)
    const tab = e.addNode(inside.id, null, 'https://example.org', { focus: true })
    const hidden = e.addNode(inside.id, tab.id, 'https://example.org/page', { focus: true })
    const blank = e.createPath(e.activeSpace.id, folder.id)
    e.setFolderCollapsed(folder.id, true)

    const removed = e.closeSelection([space.id, folder.id, tab.id, tea.id, empty.id])
    expect(removed.sort()).toEqual([tab.id, hidden.id, tea.id].sort())
    expect(e.sections.has(space.id)).toBe(true)
    expect(e.folders.has(folder.id)).toBe(false)
    expect(e.folders.has(empty.id)).toBe(false)
    expect(e.paths.has(blank.id)).toBe(false)
    expect(e.paths.has(path.id)).toBe(true)
    expect(e.node(matcha.id)?.parentId).toBe(google.id)

    e.undoClose()
    expect(e.folders.get(folder.id)?.collapsed).toBe(true)
    expect(e.folders.get(empty.id)?.sectionId).toBe(space.id)
    expect(e.paths.get(blank.id)?.folderId).toBe(folder.id)
    expect(e.node(hidden.id)?.parentId).toBe(tab.id)
    expect(e.node(matcha.id)?.parentId).toBe(tea.id)
    expect(e.canUndoClose).toBe(false)
  })

  it('can close and restore a selection of only empty folders', () => {
    const { e } = setup()
    const folder = e.createFolder(e.activeSpace.id)
    expect(e.closeSelection([folder.id])).toEqual([])
    expect(e.folders.has(folder.id)).toBe(false)
    e.undoClose()
    expect(e.folders.has(folder.id)).toBe(true)
  })

  it('closes only selected nested tabs and restores their hierarchy in one undo', () => {
    const { e, path, google, tea, matcha, sencha } = teaPath()
    const other = e.createPath(e.activeSpace.id)
    const root = e.addNode(other.id, null, 'https://other.com', { focus: true })
    const child = e.addNode(other.id, root.id, 'https://other.com/page', { focus: true })

    expect(e.closeSelection([matcha.id, tea.id, child.id, tea.id, 'missing'])).toEqual([
      matcha.id, tea.id, child.id
    ])
    expect(e.node(sencha.id)?.parentId).toBe(google.id)
    expect(path.currentNodeId).toBe(sencha.id)
    expect(other.currentNodeId).toBe(root.id)
    expect(e.peekUndoLabel()).toBe('3 tabs')

    expect(e.undoClose()).toBe(child.id)
    expect(e.node(sencha.id)?.parentId).toBe(matcha.id)
    expect(e.node(matcha.id)?.parentId).toBe(tea.id)
    expect(other.currentNodeId).toBe(child.id)
    expect(e.canUndoClose).toBe(false)
  })

  it('keeps unselected descendants when closing a root alongside a whole path', () => {
    const { e, path, google, tea } = teaPath()
    const other = e.createPath(e.activeSpace.id)
    const tab = e.addNode(other.id, null, 'https://other.com', { focus: true })
    e.closeSelection([google.id, tab.id])
    expect(e.paths.has(other.id)).toBe(false)
    expect(e.children(null, path.id).map((n) => n.id)).toEqual([tea.id])
    e.undoClose()
    expect(e.paths.has(other.id)).toBe(true)
    expect(e.node(tea.id)?.parentId).toBe(google.id)
  })

  it('closes multiple selected paths in a single undoable step', () => {
    const { e, path } = setup()
    const space = e.activeSpace
    const a = e.addNode(path.id, null, 'https://a.com', { focus: true })
    const p2 = e.createPath(space.id)
    const b = e.addNode(p2.id, null, 'https://b.com', { focus: true })
    const p3 = e.createPath(space.id)
    const c = e.addNode(p3.id, null, 'https://c.com', { focus: true })

    const removed = e.closeSelection([a.id, c.id])
    expect(new Set(removed)).toEqual(new Set([a.id, c.id]))
    expect(e.paths.has(path.id)).toBe(false)
    expect(e.paths.has(p2.id)).toBe(true)
    expect(e.paths.has(p3.id)).toBe(false)
    expect(e.currentPathId).toBe(p2.id)
    expect(e.peekUndoLabel()).toBe('2 tabs')

    // Single undo restores both closed paths and their nodes together
    e.undoClose()
    expect(e.paths.has(path.id)).toBe(true)
    expect(e.paths.has(p3.id)).toBe(true)
    expect(e.node(a.id)?.url).toBe('https://a.com')
    expect(e.node(c.id)?.url).toBe('https://c.com')
    expect(e.node(b.id)?.url).toBe('https://b.com')
  })
})
