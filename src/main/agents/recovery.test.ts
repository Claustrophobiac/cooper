import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { PathEngine } from '../paths'
import { Store } from '../store'
import { AGENT_CHECKPOINTS, checkpoint, restoreCopy } from './checkpoints'
import { WorkspacePlans } from './plans'
import { findDuplicates, findInactive } from './workspace'

const day = 86400000
function fixture() {
  const engine = new PathEngine(undefined, () => day)
  const profile = engine.ensureSpace()
  const space = engine.createSection(profile.id, 'Research', 'R')
  const folder = engine.createFolder(profile.id, 'Sources', space.id)
  const path = engine.createPath(profile.id, folder.id)
  const url = 'https://example.org/?id=private#secret'
  engine.createPin(profile.id, url)
  const root = engine.addNode(path.id, null, url, { focus: true })
  const child = engine.addNode(path.id, root.id, url, { focus: true })
  return { engine, profile, space, folder, path, root, child }
}

it('compares full URLs locally, preserves query distinctions and never returns the raw group key', () => {
  const { engine, profile, path, root } = fixture()
  engine.addNode(path.id, null, 'https://example.org/?id=other#secret', { focus: false })
  engine.addNode(path.id, null, 'https://example.org/?id=private#other', { focus: false })
  const report = findDuplicates(engine, profile.id)
  expect(report.groups).toHaveLength(1)
  expect(report.groups[0].alsoPinned).toBe(true)
  expect(report.groups[0].tabs).toHaveLength(2)
  expect(JSON.stringify(report)).not.toMatch(/private|secret/)
  engine.startDetour(root.id)
  expect(findDuplicates(engine, profile.id).groups).toEqual([])
})

it('protects the current tree and rolls up child activity through folders into Spaces', () => {
  const { engine, profile, space, folder, path, child } = fixture()
  const report = () => findInactive(engine, profile.id, 30, 31 * day)
  expect(report().spaces).toEqual([])
  engine.createPath(profile.id)
  expect(report().spaces[0].id).toBe(space.id)
  expect(report().folders[0].id).toBe(folder.id)
  expect(report().paths[0].id).toBe(path.id)
  child.lastVisitedAt = 2 * day
  expect(report().spaces).toEqual([])
  expect(report().folders).toEqual([])
  child.lastVisitedAt = 0
  child.keepLoaded = true
  expect(report().paths).toEqual([])
  expect(report().tabs.some(t => t.id === child.id)).toBe(false)
})

it('recovers a complete isolated copy without overwriting newer changes or persisting sign-in detours', () => {
  const { engine, profile, space, root } = fixture()
  const store = new Store(':memory:')
  try {
    engine.startDetour(root.id)
    root.url = 'https://login.test/'
    const saved = checkpoint(engine, store)
    space.name = 'Changed'
    store.save(engine.drainChanges(), engine.currentPathId, profile.id)
    expect(store.readCheckpoint(profile.id, saved.id)).not.toContain('login.test')
    expect(() => store.readCheckpoint('other', saved.id)).toThrow()
    const copy = restoreCopy(engine, store, saved.id)
    expect(copy.isolated).toBe(true)
    expect(engine.activeSpaceId).toBe(profile.id)
    for (const e of [engine, new PathEngine(store.load())]) {
      expect(e.sectionsInSpace(profile.id)[0].name).toBe('Changed')
      const recovered = e.sectionsInSpace(copy.id)[0]
      expect(recovered.name).toBe('Research')
      expect(recovered.id).not.toBe(space.id)
      expect(e.foldersInSpace(copy.id)[0].sectionId).toBe(recovered.id)
      const path = e.pathsInSpace(copy.id)[0]
      expect(path.folderId).toBe(e.foldersInSpace(copy.id)[0].id)
      const nodes = e.pathNodes(path.id)
      expect(nodes[1].parentId).toBe(nodes[0].id)
      expect(nodes[1].id).toBe(path.currentNodeId)
      expect(nodes[0].url).toBe(e.pinsInSpace(copy.id)[0].pinnedUrl)
    }
    engine.deleteSpace(profile.id)
    store.save(engine.drainChanges(), engine.currentPathId, copy.id)
    expect(store.checkpoints()).toEqual([])
  } finally { store.close() }
})

it('never publishes a failed restore and scopes history clearing to the selected profile', () => {
  const { engine, profile } = fixture()
  const store = new Store(':memory:')
  try {
    const saved = checkpoint(engine, store)
    vi.spyOn(store, 'save').mockImplementationOnce(() => { throw new Error('disk full') })
    expect(() => restoreCopy(engine, store, saved.id)).toThrow('disk full')
    expect(engine.spaces.size).toBe(1)
    store.clearCheckpoints('other')
    expect(store.checkpoints(profile.id)).toEqual([saved])
    store.clearCheckpoints(profile.id)
    expect(store.checkpoints()).toEqual([])
  } finally { store.close() }
})

it('keeps checkpoints across a database restart and clears only the requested scope', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-recovery-'))
  const file = join(dir, 'workspace.db')
  const { engine, profile } = fixture()
  let store = new Store(file)
  try {
    const first = checkpoint(engine, store)
    const second = engine.createSpace('Second')
    engine.createPath(second.id)
    const saved = checkpoint(engine, store)
    store.save(engine.drainChanges(), engine.currentPathId, engine.activeSpaceId)
    store.close()
    store = new Store(file)
    expect(store.checkpoints(profile.id)).toEqual([first])
    store.clearCheckpoints(profile.id)
    expect(store.checkpoints()).toEqual([saved])
    const next = new PathEngine(store.load())
    const recovered = restoreCopy(next, store, saved.id)
    expect(recovered.name).toBe('Second (recovered)')
    store.clearCheckpoints()
    expect(store.checkpoints()).toEqual([])
    expect(next.spaces.has(recovered.id)).toBe(true)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('limits what agents leave behind without touching saved checkpoints or archived Spaces', () => {
  const { engine, profile, space, path } = fixture()
  const store = new Store(':memory:')
  try {
    const mine = checkpoint(engine, store)
    engine.createPath(profile.id)
    store.save(engine.drainChanges(), engine.currentPathId, profile.id)
    const plans = new WorkspacePlans(() => false)
    path.lastUsedAt = 1
    const { archiveIds } = plans.apply(engine, store, plans.preview(engine, [{ op: 'archiveSpace', id: space.id }]).planId)
    let last = ''
    for (let i = 0; i < AGENT_CHECKPOINTS + 5; i++) last = checkpoint(engine, store, true).id
    const ids = store.checkpoints(profile.id).map(c => c.id)
    expect(ids).toHaveLength(AGENT_CHECKPOINTS + 2)
    expect(ids).toEqual(expect.arrayContaining([mine.id, archiveIds[0], last]))
  } finally { store.close() }
})
