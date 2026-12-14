import type { PathNode, PathWithNodes, Snapshot } from './types'

export type SidebarUpdate =
  | { full: Snapshot }
  | { state: Omit<Snapshot, 'paths'>; replacements: [number, PathWithNodes][] }

function sameNode(a: PathNode, b: PathNode): boolean {
  return a.id === b.id && a.pathId === b.pathId && a.parentId === b.parentId &&
    a.url === b.url && a.title === b.title && a.favicon === b.favicon &&
    a.scrollY === b.scrollY && a.createdAt === b.createdAt &&
    a.lastVisitedAt === b.lastVisitedAt && a.keepLoaded === b.keepLoaded
}

function samePath(a: PathWithNodes, b: PathWithNodes): boolean {
  for (const key of Object.keys(a) as (keyof PathWithNodes)[]) {
    if (key !== 'nodes' && a[key] !== b[key]) return false
  }
  if (a.manualPlacement !== b.manualPlacement || a.nodes.length !== b.nodes.length) return false
  for (let i = 0; i < a.nodes.length; i++) {
    if (!sameNode(a.nodes[i], b.nodes[i])) return false
  }
  return true
}

// Engine nodes mutate in place, including between saves. Keep our own baseline.
function copyPath(path: PathWithNodes): PathWithNodes {
  return { ...path, nodes: path.nodes.map(node => ({ ...node })) }
}

export class SidebarStream {
  private paths: PathWithNodes[] = []
  private spaceId: string | null = null

  reset(snapshot: Snapshot): SidebarUpdate {
    this.paths = snapshot.paths.map(copyPath)
    this.spaceId = snapshot.activeSpaceId
    return { full: snapshot }
  }

  next(snapshot: Snapshot): SidebarUpdate {
    const { paths, ...state } = snapshot
    if (this.spaceId !== state.activeSpaceId || paths.length !== this.paths.length) {
      return this.reset(snapshot)
    }
    const replacements: [number, PathWithNodes][] = []
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i]
      if (path.id !== this.paths[i].id) return this.reset(snapshot)
      if (!samePath(path, this.paths[i])) {
        replacements.push([i, path])
        this.paths[i] = copyPath(path)
      }
    }
    return { state, replacements }
  }
}

// Reassemble after crossing the context bridge so unchanged paths stay in React.
export function applySidebarUpdate(previous: Snapshot | null, update: SidebarUpdate): Snapshot | null {
  if ('full' in update) return update.full
  if (!previous) return null // Waiting for this subscription's initial full state.
  const paths = update.replacements.length ? previous.paths.slice() : previous.paths
  for (const [index, path] of update.replacements) paths[index] = path
  return { ...update.state, paths }
}
