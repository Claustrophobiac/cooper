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

  it('closing a node removes its branch and moves current to the parent', () => {
    const { e, trail, google, tea } = teaTrail()
    e.closeNode(tea.id, false)
    expect(e.trailNodes(trail.id).map((n) => n.id)).toEqual([google.id])
    expect(e.currentNode?.id).toBe(google.id)
  })

  it('alt-close removes only the node and promotes its children', () => {
    const { e, trail, google, tea, matcha } = teaTrail()
    e.closeNode(tea.id, true)
    expect(e.node(matcha.id)?.parentId).toBe(google.id)
    expect(e.trailNodes(trail.id)).toHaveLength(3)
  })

  it('undo restores a closed branch and the current page', () => {
    const { e, trail, tea, sencha } = teaTrail()
    e.closeNode(tea.id, false)
    expect(e.undoClose()).toBe(sencha.id)
    expect(e.trailNodes(trail.id)).toHaveLength(4)
    expect(e.currentNode?.id).toBe(sencha.id)
  })

  it('undo restores promoted children to their old parent', () => {
    const { e, tea, matcha } = teaTrail()
    e.closeNode(tea.id, true)
    e.undoClose()
    expect(e.node(matcha.id)?.parentId).toBe(tea.id)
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
    e.closeNode(tea.id, false)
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
      e.closeNode(login.id, false)
      e.undoClose()
      expect(e.node(login.id)?.url).toBe('https://apparath.com/login')
    })
  })
})
