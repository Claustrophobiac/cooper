import { describe, expect, it } from 'vitest'
import { Store } from './store'
import { TrailEngine, type Changes } from './trails'

function emptyChanges(): Changes {
  return {
    spaces: [],
    deletedSpaceIds: [],
    pins: [],
    deletedPinIds: [],
    sections: [],
    deletedSectionIds: [],
    folders: [],
    deletedFolderIds: [],
    trails: [],
    nodes: [],
    deletedTrailIds: [],
    deletedNodeIds: []
  }
}

describe('TrailEngine.applyRemoteChanges', () => {
  it('replaces a pristine empty default space on first sign-in instead of duplicating it', () => {
    const engine = new TrailEngine()
    const localSpace = engine.ensureSpace()
    engine.createTrail(localSpace.id)
    engine.drainChanges()

    const incoming = emptyChanges()
    incoming.spaces.push({
      id: 'remote-space-1',
      name: 'Work',
      icon: '💼',
      hue: 250,
      vivid: 1,
      isolated: false,
      currentTrailId: 'remote-trail-1',
      order: 0,
      createdAt: 100
    })
    incoming.trails.push({
      id: 'remote-trail-1',
      spaceId: 'remote-space-1',
      sectionId: null,
      folderId: null,
      title: 'Docs',
      customTitle: false,
      collapsed: false,
      currentNodeId: 'remote-node-1',
      createdAt: 100,
      lastUsedAt: 200,
      order: 0
    })
    incoming.nodes.push({
      id: 'remote-node-1',
      trailId: 'remote-trail-1',
      parentId: null,
      url: 'https://cloudflare.com',
      title: 'Cloudflare',
      favicon: null,
      scrollY: 0,
      createdAt: 100,
      lastVisitedAt: 200
    })

    const res = engine.applyRemoteChanges(incoming)
    expect(res.changed).toBe(true)
    expect(engine.spaces.has(localSpace.id)).toBe(false)
    expect(engine.spaces.has('remote-space-1')).toBe(true)
    expect(engine.activeSpaceId).toBe('remote-space-1')
    expect(engine.currentTrailId).toBe('remote-trail-1')
    // Must not re-mark applied entities as dirty.
    expect(engine.hasChanges()).toBe(false)
  })

  it('repairs parent cycles and orphaned nodes created by concurrent edits', () => {
    const engine = new TrailEngine()
    const sp = engine.ensureSpace()
    const tr = engine.createTrail(sp.id)
    engine.drainChanges()

    const incoming = emptyChanges()
    incoming.nodes.push(
      {
        id: 'a',
        trailId: tr.id,
        parentId: 'b',
        url: 'https://a.test',
        title: 'A',
        favicon: null,
        scrollY: 0,
        createdAt: 1,
        lastVisitedAt: 1
      },
      {
        id: 'b',
        trailId: tr.id,
        parentId: 'a',
        url: 'https://b.test',
        title: 'B',
        favicon: null,
        scrollY: 0,
        createdAt: 2,
        lastVisitedAt: 2
      },
      {
        id: 'orphan',
        trailId: 'non-existent-trail',
        parentId: null,
        url: 'https://orphan.test',
        title: 'Orphan',
        favicon: null,
        scrollY: 0,
        createdAt: 3,
        lastVisitedAt: 3
      }
    )

    const res = engine.applyRemoteChanges(incoming)
    expect(res.changed).toBe(true)
    expect(engine.nodes.has('orphan')).toBe(false)
    expect(res.removedNodeIds).toContain('orphan')

    // At least one node in the cycle must have been promoted to root (parentId = null).
    const a = engine.nodes.get('a')!
    const b = engine.nodes.get('b')!
    expect(a.parentId === null || b.parentId === null).toBe(true)
    expect(engine.spaces.has(sp.id)).toBe(true)
    expect(engine.hasChanges()).toBe(false)
  })
})

describe('Store sync outbox and timestamps', () => {
  it('records local saves to sync_outbox and skips outbox on saveRemote', () => {
    const store = new Store(':memory:')
    const engine = new TrailEngine()
    const sp = engine.ensureSpace()
    const trail = engine.createTrail(sp.id)
    const node = engine.addNode(trail.id, null, 'https://example.com', { focus: true })

    store.save(engine.drainChanges(), engine.currentTrailId, engine.activeSpaceId, {
      recordOutbox: true,
      now: 5000
    })

    const outbox = store.loadSyncOutbox()
    expect(outbox.some((o) => o.entityType === 'node' && o.entityId === node.id && !o.deleted)).toBe(true)
    expect(store.getSyncTimestamp('node', node.id)).toBe(5000)

    // Ack clears outbox.
    store.ackSyncOutbox(outbox)
    expect(store.countSyncOutbox()).toBe(0)

    // saveRemote persists entity + timestamp without queuing back into sync_outbox.
    const remote = emptyChanges()
    remote.nodes.push({ ...node, title: 'Updated Remotely' })
    store.saveRemote(remote, new Map([[`node:${node.id}`, 6000]]), engine.currentTrailId, engine.activeSpaceId)

    expect(store.countSyncOutbox()).toBe(0)
    expect(store.getSyncTimestamp('node', node.id)).toBe(6000)
    expect(store.load().nodes.find((n) => n.id === node.id)?.title).toBe('Updated Remotely')

    store.close()
  })
})
