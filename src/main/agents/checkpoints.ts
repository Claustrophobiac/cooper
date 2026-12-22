import { randomUUID } from 'node:crypto'
import type { PathEngine } from '../paths'
import type { Store } from '../store'

export function capture(engine: PathEngine) {
  const profile = engine.activeSpace
  const paths = engine.pathsInSpace(profile.id)
  return {
    version: 1,
    profile,
    sections: engine.sectionsInSpace(profile.id),
    folders: engine.foldersInSpace(profile.id),
    pins: engine.pinsInSpace(profile.id).map(pin => ({ ...pin, url: pin.pinnedUrl })),
    paths,
    nodes: paths.flatMap(path => engine.pathNodes(path.id).map(node => engine.pathEntry(node)))
  }
}

/** How many checkpoints agents may leave in each profile. */
export const AGENT_CHECKPOINTS = 30

export function checkpoint(engine: PathEngine, store: Store, byAgent = false) {
  const data = capture(engine)
  const summary = { id: randomUUID(), createdAt: Date.now(), tabs: data.nodes.length }
  store.saveCheckpoint(data.profile.id, summary, JSON.stringify(byAgent ? { ...data, auto: true } : data))
  if (byAgent) store.trimAgentCheckpoints(data.profile.id, AGENT_CHECKPOINTS)
  return summary
}

// A restore adds an isolated copy. Never reuse original IDs or attach to existing live views.
export function restoreCopy(engine: PathEngine, store: Store, checkpointId: string) {
  const current = engine.activeSpace
  const data: ReturnType<typeof capture> = JSON.parse(store.readCheckpoint(current.id, checkpointId))
  if (data.version !== 1 || data.profile.id !== current.id) throw new Error('Invalid checkpoint')
  const id = randomUUID()
  function remap(rows: { id: string }[]) {
    const ids = new Map(rows.map(row => [row.id, randomUUID()]))
    if (ids.size !== rows.length) throw new Error('Duplicate checkpoint ID')
    return (old: string) => {
      const mapped = ids.get(old)
      if (!mapped) throw new Error('Missing checkpoint reference')
      return mapped
    }
  }
  const section = remap(data.sections)
  const folder = remap(data.folders)
  const path = remap(data.paths)
  const node = remap(data.nodes)
  const profile = {
    ...data.profile, id, name: data.profile.name + ' (recovered)', isolated: true,
    order: (engine.orderedSpaces().at(-1)?.order ?? 0) + 1,
    currentPathId: data.profile.currentPathId ? path(data.profile.currentPathId) : null
  }
  const copy = {
    spaces: [profile],
    sections: data.sections.map(s => ({ ...s, id: section(s.id), spaceId: id })),
    folders: data.folders.map(f => ({ ...f, id: folder(f.id), spaceId: id,
      sectionId: f.sectionId ? section(f.sectionId) : null })),
    pins: data.pins.map(p => ({ ...p, id: randomUUID(), spaceId: id })),
    paths: data.paths.map(p => ({ ...p, id: path(p.id), spaceId: id,
      sectionId: p.sectionId ? section(p.sectionId) : null,
      folderId: p.folderId ? folder(p.folderId) : null,
      currentNodeId: p.currentNodeId ? node(p.currentNodeId) : null })),
    nodes: data.nodes.map(n => ({ ...n, id: node(n.id), pathId: path(n.pathId),
      parentId: n.parentId ? node(n.parentId) : null }))
  }
  // Commit before publishing. A failed SQLite transaction leaves the live engine untouched.
  store.save({ ...copy, deletedSpaceIds: [], deletedPinIds: [], deletedSectionIds: [],
    deletedFolderIds: [], deletedPathIds: [], deletedNodeIds: [] }, engine.currentPathId, current.id)
  engine.attachSavedProfile(copy)
  return profile
}
