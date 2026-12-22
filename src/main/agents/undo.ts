import type { Folder, Path, Section } from '../../shared/types'
import type { Changes } from '../paths'
import type { capture } from './checkpoints'
import { PlanError } from './server'

type Snapshot = ReturnType<typeof capture>

/** One sidebar item reduced to what a batch can change. */
export interface LayoutRow {
  id: string
  kind: 'section' | 'folder' | 'path'
  parent: string | null
  order: number
  createdAt: number
  /** Null while a path still titles itself from its page. */
  name: string | null
  manual?: boolean
}

/** Saved with each batch so undo can reverse only what the batch did. */
export interface UndoRecord {
  after: LayoutRow[]
  closedNodeIds: string[]
}

export function layoutRows(data: Pick<Snapshot, 'sections' | 'folders' | 'paths'>): LayoutRow[] {
  return [
    ...data.sections.map(({ id, name, order, createdAt }) => ({ id, kind: 'section' as const, parent: null, order, createdAt, name })),
    ...data.folders.map(({ id, name, sectionId, order, createdAt }) => ({ id, kind: 'folder' as const, parent: sectionId, order, createdAt, name })),
    ...data.paths.map(p => ({ id: p.id, kind: 'path' as const, parent: p.folderId ?? p.sectionId, order: p.order, createdAt: p.createdAt,
      name: p.customTitle ? p.title : null, manual: !!p.manualPlacement }))
  ]
}

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map(row => [row.id, row]))
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])

function sequence(rows: Map<string, LayoutRow>, parent: string | null): string[] {
  return [...rows.values()].filter(row => row.parent === parent)
    .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt).map(row => row.id)
}

/**
 * Reverses one batch while keeping everything done since: new pages, new paths and
 * later closes all stay. Throws if the user has edited the same items again.
 */
export function undoChanges(current: Snapshot, before: Snapshot, { after, closedNodeIds }: UndoRecord): Changes {
  const requireUnchanged = (ok: boolean) => {
    if (!ok) throw new PlanError('These items changed again after the agent edit. Restore a copy instead.')
  }
  const was = byId(layoutRows(before))
  const did = byId(after)
  const live = byId(layoutRows(current))
  const liveNodes = byId(current.nodes)
  const next = new Map([...live].map(([id, row]) => [id, { ...row }]))

  requireUnchanged(!closedNodeIds.some(id => liveNodes.has(id)))
  for (const [id, old] of was) {
    const result = did.get(id)
    const now = live.get(id)
    if (!result) {
      requireUnchanged(!now)
      next.set(id, { ...old })
      continue
    }
    if (!now) continue // Closed since. Leave it closed.
    const row = next.get(id)!
    if (old.name !== result.name) {
      requireUnchanged(now.name === result.name)
      row.name = old.name
    }
    if (old.parent !== result.parent) {
      requireUnchanged(now.parent === result.parent)
      row.parent = old.parent
      row.manual = old.manual
    }
  }
  // The original container may have been closed since. Use the nearest one that remains.
  for (const row of next.values()) {
    while (row.parent && !next.has(row.parent)) row.parent = was.get(row.parent)?.parent ?? null
  }
  // Remove what the batch created, unless something new lives there now.
  const removed = { folder: [] as string[], section: [] as string[] }
  for (const kind of ['folder', 'section'] as const) {
    for (const row of after) {
      if (row.kind !== kind || was.has(row.id) || !next.has(row.id)) continue
      if ([...next.values()].some(child => child.parent === row.id)) continue
      next.delete(row.id)
      removed[kind].push(row.id)
    }
  }
  for (const parent of new Set([...was.values(), ...did.values()].map(row => row.parent))) {
    const oldOrder = sequence(was, parent)
    const batchOrder = sequence(did, parent)
    if (same(oldOrder, batchOrder)) continue
    const liveOrder = sequence(live, parent)
    requireUnchanged(same(batchOrder.filter(id => liveOrder.includes(id)), liveOrder.filter(id => batchOrder.includes(id))))
    const members = new Set(sequence(next, parent))
    const order = oldOrder.filter(id => members.has(id))
    for (const [i, id] of liveOrder.entries()) {
      if (!members.has(id) || order.includes(id)) continue
      const above = liveOrder.slice(0, i).findLast(other => order.includes(other))
      order.splice(above ? order.indexOf(above) + 1 : 0, 0, id)
    }
    for (const id of members) if (!order.includes(id)) order.push(id)
    order.forEach((id, i) => { next.get(id)!.order = i })
  }

  const sections = new Map([...before.sections, ...current.sections].map(s => [s.id, s]))
  const folders = new Map([...before.folders, ...current.folders].map(f => [f.id, f]))
  const paths = new Map([...before.paths, ...current.paths].map(p => [p.id, p]))
  const oldPaths = byId(before.paths)
  const changes: Changes = {
    spaces: [], pins: [], deletedSpaceIds: [], deletedPinIds: [],
    sections: [], folders: [], paths: [], nodes: [],
    deletedSectionIds: removed.section, deletedFolderIds: removed.folder, deletedPathIds: [], deletedNodeIds: []
  }
  for (const row of next.values()) {
    const now = live.get(row.id)
    if (now && now.name === row.name && now.parent === row.parent && now.order === row.order && now.manual === row.manual) continue
    const { id, order, parent } = row
    if (row.kind === 'section') changes.sections.push({ ...sections.get(id)!, name: row.name!, order } satisfies Section)
    else if (row.kind === 'folder') changes.folders.push({ ...folders.get(id)!, name: row.name!, sectionId: parent, order } satisfies Folder)
    else {
      const inFolder = parent !== null && next.get(parent)?.kind === 'folder'
      const path = paths.get(id)!
      changes.paths.push({
        ...path, order, manualPlacement: !!row.manual,
        ...(now && now.name !== row.name ? { title: oldPaths.get(id)!.title, customTitle: row.name !== null } : {}),
        folderId: inFolder ? parent : null, sectionId: inFolder ? null : parent
      } satisfies Path)
    }
  }
  const oldNodes = byId(before.nodes)
  const returning = new Map(closedNodeIds.flatMap(id => {
    const node = oldNodes.get(id)
    return node && next.has(node.pathId) ? [[id, node] as const] : []
  }))
  for (const node of returning.values()) {
    let parentId = node.parentId
    while (parentId && !liveNodes.has(parentId) && !returning.has(parentId)) parentId = oldNodes.get(parentId)?.parentId ?? null
    changes.nodes.push({ ...node, parentId })
  }
  return changes
}
