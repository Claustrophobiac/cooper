import { afterEach, expect, it, vi } from 'vitest'
import { PathEngine } from '../paths'
import { Store } from '../store'
import { WorkspacePlans, formatPlanDetail, recoverLayout, summarizePlanToast } from './plans'
import { parseWorkspaceRequest } from '../../shared/agent-protocol'

const databases: Store[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
  vi.restoreAllMocks()
})

function fixture() {
  const engine = new PathEngine()
  const profile = engine.ensureSpace()
  const a = engine.createSection(profile.id, 'A')
  const b = engine.createSection(profile.id, 'B')
  const folder = engine.createFolder(profile.id, 'Docs', a.id)
  const path = engine.createPath(profile.id, folder.id)
  const root = engine.addNode(path.id, null, 'https://example.com/?secret=yes', { focus: true })
  const child = engine.addNode(path.id, root.id, 'https://example.com/child', { focus: true })
  engine.createPath(profile.id)
  const store = new Store(':memory:')
  databases.push(store)
  store.save(engine.drainChanges(), engine.currentPathId, engine.activeSpaceId)
  const loaded = new Set<string>()
  const plans = new WorkspacePlans(id => loaded.has(id))
  return { engine, store, plans, profile, a, b, folder, path, root, child, loaded }
}

it('previews without editing, commits one batch and undoes it after reload', () => {
  const { engine, store, plans, a, b, folder, path, root, child } = fixture()
  const preview = plans.preview(engine, [
    { op: 'createSpace', name: 'Project', alias: 'project' },
    { op: 'createFolder', name: 'Resources', spaceId: 'project', alias: 'resources' },
    { op: 'movePath', id: path.id, destinationId: 'resources' },
    { op: 'moveFolder', id: folder.id, spaceId: b.id },
    { op: 'rename', id: folder.id, name: 'Books' },
    { op: 'reorderSpace', id: 'project', beforeId: a.id }
  ])
  expect(engine.sections.size).toBe(2)
  expect(path.folderId).toBe(folder.id)
  expect(store.checkpoints()).toEqual([])
  expect(JSON.stringify(preview)).not.toContain('secret')
  const result = plans.apply(engine, store, preview.planId)
  expect(engine.nodes.get(child.id)).toBe(child)
  expect(path.folderId).toBe(result.created.resources)
  expect(folder.sectionId).toBe(b.id)
  expect(folder.name).toBe('Books')
  expect(engine.hasChanges()).toBe(false)
  expect(() => plans.apply(engine, store, preview.planId)).toThrow(/Preview again/)
  const reloaded = new PathEngine(store.load())
  expect(reloaded.paths.get(path.id)?.folderId).toBe(result.created.resources)
  recoverLayout(reloaded, store, result.checkpointId, true)
  expect(reloaded.folders.get(folder.id)?.name).toBe('Docs')
  expect(reloaded.paths.get(path.id)?.folderId).toBe(folder.id)
  expect(reloaded.nodes.get(child.id)?.parentId).toBe(root.id)
  expect(store.load().sections).toHaveLength(2)
  expect(store.checkpoints()[0].undoable).toBeUndefined()
})

it('merges Spaces and folders without flattening the browsing tree', () => {
  const { engine, store, plans, a, b, folder, path, child, root } = fixture()
  const preview = plans.preview(engine, [
    { op: 'merge', id: a.id, intoId: b.id },
    { op: 'createFolder', alias: 'new', spaceId: b.id, name: 'Merged' },
    { op: 'merge', id: folder.id, intoId: 'new' }
  ])
  const result = plans.apply(engine, store, preview.planId)
  expect(engine.sections.has(a.id)).toBe(false)
  expect(engine.allPathsInSection(b.id)).toEqual([path])
  expect(engine.folders.has(folder.id)).toBe(false)
  expect(child.parentId).toBe(root.id)
  recoverLayout(engine, store, result.checkpointId, true)
  expect(engine.allPathsInSection(a.id)).toEqual([path])
})

it('archives dormant Spaces and restores their original IDs and nesting in the same profile', () => {
  const { engine, store, plans, a, profile, path, root, child, loaded } = fixture()
  const steps = [{ op: 'archiveSpace' as const, id: a.id }]
  const preview = plans.preview(engine, steps)
  loaded.add(root.id)
  expect(() => plans.apply(engine, store, preview.planId)).toThrow(/loaded/)
  expect(store.checkpoints()).toEqual([])
  loaded.clear()
  const result = plans.apply(engine, store, plans.preview(engine, steps).planId)
  expect(engine.nodes.has(root.id)).toBe(false)
  expect(store.checkpoints(profile.id).some(item => item.archiveName === 'A')).toBe(true)
  const reloaded = new PathEngine(store.load())
  recoverLayout(reloaded, store, result.archiveIds[0], false)
  expect(reloaded.allPathsInSection(a.id)[0].id).toBe(path.id)
  expect(reloaded.nodes.get(child.id)?.parentId).toBe(root.id)
  expect(store.checkpoints()).toHaveLength(1)
  expect(() => recoverLayout(reloaded, store, result.checkpointId, true)).toThrow(/changed/)
})

it('rejects other profiles, stale or expired previews, arbitrary actions and conflicting undo', () => {
  const { engine, store, plans, a } = fixture()
  const steps = [{ op: 'rename' as const, id: a.id, name: 'Renamed' }]
  expect(parseWorkspaceRequest({ command: 'workspace.preview', steps: [{ ...steps[0], extra: true }] })).toBeNull()
  expect(parseWorkspaceRequest({ command: 'workspace.preview', steps: [{ op: 'delete', id: a.id }] })).toBeNull()
  const other = engine.createSpace('Other')
  const outside = engine.createSection(other.id)
  expect(() => plans.preview(engine, [{ ...steps[0], id: outside.id }])).toThrow()
  const stale = plans.preview(engine, steps)
  engine.renameSection(a.id, 'User edit')
  expect(() => plans.apply(engine, store, stale.planId)).toThrow(/changed/)
  const expired = plans.preview(engine, steps)
  const time = vi.spyOn(Date, 'now').mockReturnValue(expired.expiresAt)
  expect(() => plans.get(engine, expired.planId)).toThrow()
  time.mockRestore()
  store.save(engine.drainChanges(), engine.currentPathId, engine.activeSpaceId)
  const result = plans.apply(engine, store, plans.preview(engine, steps).planId)
  engine.renameSection(a.id, 'Keep')
  expect(() => recoverLayout(engine, store, result.checkpointId, true)).toThrow(/changed/)
  expect(a.name).toBe('Keep')
})

it('rolls back checkpoint and layout together if an archive write fails', () => {
  const { engine, store, plans, a } = fixture()
  const plan = plans.preview(engine, [{ op: 'archiveSpace', id: a.id }])
  const save = store.saveCheckpoint.bind(store)
  vi.spyOn(store, 'saveCheckpoint').mockImplementationOnce(save).mockImplementationOnce(() => { throw Error('Disk full') })
  expect(() => plans.apply(engine, store, plan.planId)).toThrow('Disk full')
  expect(store.checkpoints()).toEqual([])
  expect(store.load().sections).toHaveLength(2)
  expect(engine.sections.get(a.id)).toBe(a)
})

it('restores archived content on batch undo and keeps unrelated changes to pins', () => {
  const { engine, store, plans, a, b, child, profile } = fixture()
  const plan = plans.preview(engine, [
    { op: 'archiveSpace', id: a.id },
    { op: 'rename', id: b.id, name: 'Work' }
  ])
  const result = plans.apply(engine, store, plan.planId)
  const pin = engine.createPin(profile.id, 'https://example.test')
  store.save(engine.drainChanges(), engine.currentPathId, profile.id)
  recoverLayout(engine, store, result.checkpointId, true)
  expect(engine.pins.get(pin.id)).toBe(pin)
  expect(b.name).toBe('B')
  expect(engine.nodes.has(child.id)).toBe(true)
  expect(store.checkpoints()).toHaveLength(1)
  expect(store.load().nodes).toHaveLength(2)
})

it('blocks protected archives and invalidates a preview after activity or revocation', () => {
  const { engine, plans, a, root } = fixture()
  const steps = [{ op: 'archiveSpace' as const, id: a.id }]
  const plan = plans.preview(engine, steps)
  root.lastVisitedAt++
  expect(() => plans.get(engine, plan.planId)).toThrow(/changed/)
  const next = plans.preview(engine, steps)
  plans.clear()
  expect(() => plans.get(engine, next.planId)).toThrow(/unavailable/)
  root.keepLoaded = true
  expect(() => plans.preview(engine, steps)).toThrow(/protected/)
})

it('closes dormant leaf tabs and paths reversibly while protecting trees and active items', () => {
  const { engine, store, plans, path, root, child } = fixture()
  // Cannot close a parent tab that has children (preserves browsing tree)
  expect(() => plans.preview(engine, [{ op: 'closeTab', id: root.id }])).toThrow(/child/)
  // Can close the leaf duplicate/child tab and undo it cleanly
  const tabPlan = plans.preview(engine, [{ op: 'closeTab', id: child.id }])
  const tabApplied = plans.apply(engine, store, tabPlan.planId)
  expect(engine.nodes.has(child.id)).toBe(false)
  expect(engine.nodes.has(root.id)).toBe(true)
  recoverLayout(engine, store, tabApplied.checkpointId, true)
  expect(engine.nodes.has(child.id)).toBe(true)

  // Can close an entire dormant path and undo it cleanly
  const pathPlan = plans.preview(engine, [{ op: 'closePath', id: path.id }])
  const pathApplied = plans.apply(engine, store, pathPlan.planId)
  expect(engine.paths.has(path.id)).toBe(false)
  expect(engine.nodes.size).toBe(0)
  recoverLayout(engine, store, pathApplied.checkpointId, true)
  expect(engine.paths.has(path.id)).toBe(true)
  expect(engine.nodes.has(root.id)).toBe(true)
  expect(engine.nodes.has(child.id)).toBe(true)

  // Blocks closing the active path
  engine.currentPathId = path.id
  expect(() => plans.preview(engine, [{ op: 'closePath', id: path.id }])).toThrow(/active/)
})

it('formats human-readable summaries without raw UUIDs and caps dialog detail lines', () => {
  const { engine, plans, path, b } = fixture()
  const movePlan = plans.preview(engine, [{ op: 'movePath', id: path.id, destinationId: b.id }])
  expect(movePlan.summary[0]).toBe('Move “example.com” to B')
  expect(movePlan.summary[0]).not.toContain(path.id)

  const closePlan = plans.preview(engine, [{ op: 'closePath', id: path.id }])
  expect(closePlan.summary[0]).toBe('Close “example.com” (2 tabs)')

  const many = Array.from({ length: 12 }, (_, i) => `Move “Page ${i + 1}” to Work`)
  const detail = formatPlanDetail(many, 8)
  expect(detail.split('\n')).toHaveLength(9)
  expect(detail.endsWith('…and 4 more changes')).toBe(true)

  expect(summarizePlanToast([{ op: 'movePath', id: path.id, destinationId: b.id }])).toBe('Moved 1 path')
  expect(summarizePlanToast([
    { op: 'createSpace', alias: 's', name: 'S' },
    { op: 'movePath', id: path.id, destinationId: 's' }
  ])).toBe('Organized 2 changes')
})
