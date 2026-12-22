import { restingPin } from './pin-activity'
import { destination, existingMatches, ruleError } from '../shared/auto-file'
import { randomUUID } from 'node:crypto'
import {
  SPACE_HUES,
  type CloseMode,
  type Folder,
  type ItemRef,
  type Pin,
  type PlacePos,
  type Section,
  type Space,
  type Path,
  type PathNode
} from '../shared/types'

export type TopRef = ItemRef
export type TabRef = { kind: 'pin' | 'path'; id: string }

/** Everything a close removed or moved, so it can be put back. */
interface ClosedRecord {
  label: string
  section: Section | null
  folders: Folder[]
  paths: Path[]
  nodes: PathNode[]
  reparented: { id: string; parentId: string | null }[]
  prevPathId: string | null
  prevNodeId: string | null
  prevPathCurrents: { pathId: string; nodeId: string | null }[]
}

export interface Changes {
  spaces: Space[]
  deletedSpaceIds: string[]
  pins: Pin[]
  deletedPinIds: string[]
  sections: Section[]
  deletedSectionIds: string[]
  folders: Folder[]
  deletedFolderIds: string[]
  paths: Path[]
  nodes: PathNode[]
  deletedPathIds: string[]
  deletedNodeIds: string[]
}

export interface EngineData {
  spaces: Space[]
  pins?: Pin[]
  sections?: Section[]
  folders?: Folder[]
  paths: Path[]
  nodes: PathNode[]
  currentPathId?: string | null
  activeSpaceId?: string | null
}

const UNDO_LIMIT = 20
/** Hues new spaces cycle through: olive, blue, rose, teal, amber, violet, green, coral. */
export { SPACE_HUES }

/**
 * The path model: Space → Paths → Nodes (a tree per path).
 * Pure state, no Electron, so it can be unit tested.
 */
export class PathEngine {
  spaces = new Map<string, Space>()
  pins = new Map<string, Pin>()
  sections = new Map<string, Section>()
  folders = new Map<string, Folder>()
  paths = new Map<string, Path>()
  nodes = new Map<string, PathNode>()
  currentPathId: string | null = null
  activeSpaceId: string | null = null

  private undoStack: ClosedRecord[] = []
  /** How to reverse the last close, ungroup or move of a Space, by its id. In memory only. */
  private sectionUndos = new Map<string, () => boolean>()
  /** Nodes inside a sign-in/payment flow → the page they started on. */
  private detours = new Map<string, Pick<PathNode, 'url' | 'title' | 'favicon'>>()
  /** Secondary indexes to avoid O(N) full-table scans on snapshot() and tree queries. */
  private nodesByPath = new Map<string, Set<PathNode>>()
  private pathsBySpace = new Map<string, Set<Path>>()
  private foldersBySpace = new Map<string, Set<Folder>>()
  private sectionsBySpace = new Map<string, Set<Section>>()
  private pinsBySpace = new Map<string, Set<Pin>>()
  private dirtySpaces = new Set<string>()
  private dirtyPins = new Set<string>()
  private dirtySections = new Set<string>()
  private dirtyFolders = new Set<string>()
  private dirtyPaths = new Set<string>()
  private dirtyNodes = new Set<string>()
  private deletedPins = new Set<string>()
  private deletedSections = new Set<string>()
  private deletedFolders = new Set<string>()
  private deletedPaths = new Set<string>()
  private deletedNodes = new Set<string>()
  private deletedSpaces = new Set<string>()

  constructor(
    data?: EngineData,
    private now: () => number = Date.now,
    private newId: () => string = randomUUID
  ) {
    if (data) this.loadEntities(data)
    this.currentPathId = data?.currentPathId ?? null
    if (this.currentPathId && !this.paths.has(this.currentPathId)) this.currentPathId = null
    this.activeSpaceId = data?.activeSpaceId ?? this.currentPath?.spaceId ?? null
    if (this.activeSpaceId && !this.spaces.has(this.activeSpaceId)) this.activeSpaceId = null
  }

  /** Publish an already committed layout without replacing live page or pin objects. */
  publishLayout(c: Changes) {
    for (const id of c.deletedNodeIds) {
      const n = this.nodes.get(id)!
      this.indexDel(this.nodesByPath, n.pathId, n)
      this.nodes.delete(id)
    }
    const patch = <T extends { id: string; spaceId: string }>(
      rows: Map<string, T>, index: Map<string, Set<T>>, deleted: string[], updates: T[]
    ) => {
      for (const id of deleted) {
        const row = rows.get(id)!
        this.indexDel(index, row.spaceId, row)
        rows.delete(id)
      }
      for (const row of updates) {
        const existing = rows.get(row.id)
        if (existing) Object.assign(existing, row)
        else {
          rows.set(row.id, row)
          this.indexAdd(index, row.spaceId, row)
        }
      }
    }
    patch(this.sections, this.sectionsBySpace, c.deletedSectionIds, c.sections)
    patch(this.folders, this.foldersBySpace, c.deletedFolderIds, c.folders)
    patch(this.paths, this.pathsBySpace, c.deletedPathIds, c.paths)
    for (const node of c.nodes) {
      this.nodes.set(node.id, node)
      this.indexAdd(this.nodesByPath, node.pathId, node)
    }
  }

  attachSavedProfile(data: EngineData) {
    if (data.spaces.length !== 1 || this.spaces.has(data.spaces[0].id)) throw new Error('Expected a new profile')
    this.loadEntities(data)
  }

  private loadEntities(data: EngineData) {
    for (const s of data.spaces ?? []) this.spaces.set(s.id, s)
    for (const saved of data.pins ?? []) {
      const p = restingPin(saved)
      if (this.spaces.has(p.spaceId)) {
        this.pins.set(p.id, p)
        this.indexAdd(this.pinsBySpace, p.spaceId, p)
      }
    }
    for (const sec of data.sections ?? []) {
      this.sections.set(sec.id, sec)
      this.indexAdd(this.sectionsBySpace, sec.spaceId, sec)
    }
    for (const f of data.folders ?? []) {
      const sec = f.sectionId ? this.sections.get(f.sectionId) : undefined
      const folder = { ...f, sectionId: sec && sec.spaceId === f.spaceId ? sec.id : null }
      this.folders.set(folder.id, folder)
      this.indexAdd(this.foldersBySpace, folder.spaceId, folder)
    }
    for (const t of data.paths ?? []) {
      const folder = t.folderId ? this.folders.get(t.folderId) : undefined
      const validFolder = folder && folder.spaceId === t.spaceId ? folder.id : null
      const sec = !validFolder && t.sectionId ? this.sections.get(t.sectionId) : undefined
      const validSec = sec && sec.spaceId === t.spaceId ? sec.id : null
      const path = { ...t, folderId: validFolder, sectionId: validSec }
      this.paths.set(path.id, path)
      this.indexAdd(this.pathsBySpace, path.spaceId, path)
    }
    for (const n of data.nodes ?? []) {
      this.nodes.set(n.id, n)
      this.indexAdd(this.nodesByPath, n.pathId, n)
    }
  }

  private indexAdd<T>(map: Map<string, Set<T>>, key: string, item: T): void {
    let set = map.get(key)
    if (!set) {
      set = new Set()
      map.set(key, set)
    }
    set.add(item)
  }

  private indexDel<T>(map: Map<string, Set<T>>, key: string, item: T): void {
    const set = map.get(key)
    if (!set) return
    set.delete(item)
    if (set.size === 0) map.delete(key)
  }

  // ── queries ────────────────────────────────────────────────

  /** The space on screen. Creates a default one if none exist. */
  get activeSpace(): Space {
    const s = this.activeSpaceId ? this.spaces.get(this.activeSpaceId) : undefined
    if (s) return s
    const first = this.ensureSpace()
    this.activeSpaceId = first.id
    return first
  }

  orderedSpaces(): Space[] {
    return [...this.spaces.values()].sort((a, b) => a.order - b.order)
  }

  get currentPath(): Path | null {
    return this.currentPathId ? (this.paths.get(this.currentPathId) ?? null) : null
  }

  get currentNode(): PathNode | null {
    const id = this.currentPath?.currentNodeId
    return id ? (this.nodes.get(id) ?? null) : null
  }

  node(id: string): PathNode | undefined {
    return this.nodes.get(id)
  }

  children(nodeId: string | null, pathId: string): PathNode[] {
    const set = this.nodesByPath.get(pathId)
    if (!set || set.size === 0) return []
    const out: PathNode[] = []
    for (const n of set) {
      if (n.parentId === nodeId) out.push(n)
    }
    out.sort((a, b) => a.createdAt - b.createdAt)
    return out
  }

  pathNodes(pathId: string): PathNode[] {
    const set = this.nodesByPath.get(pathId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.createdAt - b.createdAt)
  }

  sectionsInSpace(spaceId: string): Section[] {
    const set = this.sectionsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  foldersInSpace(spaceId: string): Folder[] {
    const set = this.foldersBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  foldersInSection(sectionId: string): Folder[] {
    const sec = this.sections.get(sectionId)
    const set = sec ? this.foldersBySpace.get(sec.spaceId) : undefined
    if (!set || set.size === 0) return []
    const out: Folder[] = []
    for (const f of set) {
      if (f.sectionId === sectionId) out.push(f)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  rootFoldersInSpace(spaceId: string): Folder[] {
    const set = this.foldersBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    const out: Folder[] = []
    for (const f of set) {
      if (f.sectionId === null) out.push(f)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  pathsInFolder(folderId: string): Path[] {
    const folder = this.folders.get(folderId)
    const set = folder ? this.pathsBySpace.get(folder.spaceId) : undefined
    if (!set || set.size === 0) return []
    const out: Path[] = []
    for (const t of set) {
      if (t.folderId === folderId) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  directPathsInSection(sectionId: string): Path[] {
    const sec = this.sections.get(sectionId)
    const set = sec ? this.pathsBySpace.get(sec.spaceId) : undefined
    if (!set || set.size === 0) return []
    const out: Path[] = []
    for (const t of set) {
      if (t.folderId === null && t.sectionId === sectionId) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  /** All paths inside a sidebar Space, including those nested inside its folders. */
  allPathsInSection(sectionId: string): Path[] {
    const sec = this.sections.get(sectionId)
    const set = sec ? this.pathsBySpace.get(sec.spaceId) : undefined
    if (!set || set.size === 0) return []
    const folderIds = new Set(this.foldersInSection(sectionId).map((f) => f.id))
    const out: Path[] = []
    for (const t of set) {
      if (t.sectionId === sectionId || (t.folderId !== null && folderIds.has(t.folderId))) out.push(t)
    }
    return out
  }

  /** Which sidebar Space (section) a path belongs to (directly or via its folder). */
  sectionOfPath(path: Path): string | null {
    if (path.folderId) return this.folders.get(path.folderId)?.sectionId ?? null
    return path.sectionId
  }

  rootPathsInSpace(spaceId: string): Path[] {
    const set = this.pathsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    const out: Path[] = []
    for (const t of set) {
      if (t.folderId === null && t.sectionId === null) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  pathsInSpace(spaceId: string): Path[] {
    const set = this.pathsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  /** Sidebar Spaces, unsectioned folders, and unfiled paths in unified top-level display order. */
  topItems(
    spaceId: string
  ): ({ kind: 'section'; item: Section } | { kind: 'folder'; item: Folder } | { kind: 'path'; item: Path })[] {
    return [
      ...this.sectionsInSpace(spaceId).map((item) => ({ kind: 'section' as const, item })),
      ...this.rootFoldersInSpace(spaceId).map((item) => ({ kind: 'folder' as const, item })),
      ...this.rootPathsInSpace(spaceId).map((item) => ({ kind: 'path' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
  }

  /** Folders and direct paths inside a sidebar Space, in unified display order. */
  sectionItems(sectionId: string): ({ kind: 'folder'; item: Folder } | { kind: 'path'; item: Path })[] {
    return [
      ...this.foldersInSection(sectionId).map((item) => ({ kind: 'folder' as const, item })),
      ...this.directPathsInSection(sectionId).map((item) => ({ kind: 'path' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
  }

  /**
   * Everything a ⌘-number shortcut can jump to, top to bottom as the sidebar shows it:
   * pins first, then paths (walking into Spaces and folders). Empty paths are skipped.
   */
  tabOrder(spaceId: string): TabRef[] {
    const out: TabRef[] = this.pinsInSpace(spaceId).map(
      (p) => ({ kind: 'pin' as const, id: p.id })
    )
    const addPath = (t: Path): void => {
      if (this.pathNodes(t.id).length) out.push({ kind: 'path', id: t.id })
    }
    const addFolder = (f: Folder): void => this.pathsInFolder(f.id).forEach(addPath)
    for (const top of this.topItems(spaceId)) {
      if (top.kind === 'path') addPath(top.item)
      else if (top.kind === 'folder') addFolder(top.item)
      else
        for (const x of this.sectionItems(top.item.id)) {
          if (x.kind === 'path') addPath(x.item)
          else addFolder(x.item)
        }
    }
    return out
  }

  /** An order value that puts an item above every other top-level item in the space. */
  private topOrder(spaceId: string, except?: string): number {
    let min = Infinity
    for (const s of this.sectionsBySpace.get(spaceId) ?? []) if (s.id !== except && s.order < min) min = s.order
    for (const f of this.foldersBySpace.get(spaceId) ?? [])
      if (f.sectionId === null && f.id !== except && f.order < min) min = f.order
    for (const t of this.pathsBySpace.get(spaceId) ?? [])
      if (t.folderId === null && t.sectionId === null && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrder(spaceId: string, except?: string): number {
    let max = -Infinity
    for (const s of this.sectionsBySpace.get(spaceId) ?? []) if (s.id !== except && s.order > max) max = s.order
    for (const f of this.foldersBySpace.get(spaceId) ?? [])
      if (f.sectionId === null && f.id !== except && f.order > max) max = f.order
    for (const t of this.pathsBySpace.get(spaceId) ?? [])
      if (t.folderId === null && t.sectionId === null && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  private topOrderInSection(sectionId: string, except?: string): number {
    const sec = this.sections.get(sectionId)
    if (!sec) return 0
    let min = Infinity
    for (const f of this.foldersBySpace.get(sec.spaceId) ?? [])
      if (f.sectionId === sectionId && f.id !== except && f.order < min) min = f.order
    for (const t of this.pathsBySpace.get(sec.spaceId) ?? [])
      if (t.folderId === null && t.sectionId === sectionId && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrderInSection(sectionId: string, except?: string): number {
    const sec = this.sections.get(sectionId)
    if (!sec) return 0
    let max = -Infinity
    for (const f of this.foldersBySpace.get(sec.spaceId) ?? [])
      if (f.sectionId === sectionId && f.id !== except && f.order > max) max = f.order
    for (const t of this.pathsBySpace.get(sec.spaceId) ?? [])
      if (t.folderId === null && t.sectionId === sectionId && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  private topOrderInFolder(folderId: string, except?: string): number {
    const folder = this.folders.get(folderId)
    if (!folder) return 0
    let min = Infinity
    for (const t of this.pathsBySpace.get(folder.spaceId) ?? [])
      if (t.folderId === folderId && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrderInFolder(folderId: string, except?: string): number {
    const folder = this.folders.get(folderId)
    if (!folder) return 0
    let max = -Infinity
    for (const t of this.pathsBySpace.get(folder.spaceId) ?? [])
      if (t.folderId === folderId && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  /** The path immediately below `pathId` in its container, or null if it's last. */
  afterPathId(pathId: string): string | null {
    const path = this.paths.get(pathId)
    if (!path) return null
    const list = path.folderId
      ? this.pathsInFolder(path.folderId)
      : path.sectionId
        ? this.directPathsInSection(path.sectionId)
        : this.rootPathsInSpace(path.spaceId)
    const i = list.findIndex((t) => t.id === pathId)
    return i >= 0 ? (list[i + 1]?.id ?? null) : null
  }

  /** The slot immediately after `path` in its container (folder, section, or top level). */
  afterPathTarget(pathId: string): { folderId: string | null; sectionId: string | null; before: ItemRef | null } {
    const path = this.paths.get(pathId)
    if (!path) return { folderId: null, sectionId: null, before: null }
    if (path.folderId) {
      const list = this.pathsInFolder(path.folderId)
      const next = list[list.findIndex((t) => t.id === pathId) + 1]
      return { folderId: path.folderId, sectionId: null, before: next ? { kind: 'path', id: next.id } : null }
    }
    if (path.sectionId) {
      const list = this.sectionItems(path.sectionId)
      const next = list[list.findIndex((x) => x.kind === 'path' && x.item.id === pathId) + 1]
      return {
        folderId: null,
        sectionId: path.sectionId,
        before: next ? { kind: next.kind, id: next.item.id } : null
      }
    }
    const list = this.topItems(path.spaceId)
    const next = list[list.findIndex((x) => x.kind === 'path' && x.item.id === pathId) + 1]
    return { folderId: null, sectionId: null, before: next ? { kind: next.kind, id: next.item.id } : null }
  }

  private insertIndex<T>(list: T[], match: (item: T) => boolean, pos: PlacePos): number {
    const at = list.findIndex(match)
    if (at < 0) return list.length
    return pos === 'after' ? at + 1 : at
  }

  /**
   * Places a path into `folderId`, `sectionId`, or profile top level, either
   * before/after `ref` or at the end when `ref` is null.
   */
  placePath(
    pathId: string,
    target: { folderId: string | null; sectionId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  ): void {
    const path = this.paths.get(pathId)
    if (!path) return
    const pos = target.pos ?? 'before'
    const ref = target.ref ?? null
    if (ref && ref.kind === 'path' && ref.id === pathId) return

    let folderId = target.folderId ?? null
    let sectionId = folderId ? null : (target.sectionId ?? null)

    if (folderId !== null) {
      const folder = this.folders.get(folderId)
      if (!folder || folder.spaceId !== path.spaceId) return
    } else if (sectionId !== null) {
      const sec = this.sections.get(sectionId)
      if (!sec || sec.spaceId !== path.spaceId) return
    }

    this.markManualPlacement(path)
    if (path.folderId !== folderId || path.sectionId !== sectionId) {
      path.folderId = folderId
      path.sectionId = sectionId
      this.markPath(path)
    }

    if (folderId !== null) {
      const list = this.pathsInFolder(folderId).filter((t) => t.id !== pathId)
      const idx = ref?.kind === 'path' ? this.insertIndex(list, (t) => t.id === ref.id, pos) : list.length
      list.splice(idx, 0, path)
      list.forEach((t, i) => {
        if (t.order !== i) {
          t.order = i
          this.markPath(t)
        }
      })
    } else if (sectionId !== null) {
      const list = this.sectionItems(sectionId).filter((x) => !(x.kind === 'path' && x.item.id === pathId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'path', item: path })
      this.renumberItems(list)
    } else {
      const list = this.topItems(path.spaceId).filter((x) => !(x.kind === 'path' && x.item.id === pathId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'path', item: path })
      this.renumberItems(list)
    }
  }

  /**
   * Moves a path into `folderId` (or top level when null), placed right before
   * `before` (or last when null). Renumbers the destination container.
   */
  movePathToFolder(pathId: string, folderId: string | null, before: TopRef | null = null): void {
    this.placePath(pathId, { folderId, sectionId: null, ref: before, pos: 'before' })
  }

  /**
   * Drag and drop: puts a path just before `beforePathId` (in that path's
   * container), or last at top level when null.
   */
  reorderPath(pathId: string, beforePathId: string | null): void {
    const target = beforePathId ? this.paths.get(beforePathId) : undefined
    this.placePath(pathId, {
      folderId: target?.folderId ?? null,
      sectionId: target?.folderId ? null : (target?.sectionId ?? null),
      ref: beforePathId ? { kind: 'path', id: beforePathId } : null,
      pos: 'before'
    })
  }

  /** Places a folder into `sectionId` (or top level when null), before/after `ref` or last. */
  placeFolder(folderId: string, target: { sectionId: string | null; ref?: ItemRef | null; pos?: PlacePos }): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    const pos = target.pos ?? 'before'
    const ref = target.ref ?? null
    if (ref && ref.kind === 'folder' && ref.id === folderId) return
    if (target.sectionId !== null) {
      const sec = this.sections.get(target.sectionId)
      if (!sec || sec.spaceId !== folder.spaceId) return
    }
    if (folder.sectionId !== target.sectionId) {
      folder.sectionId = target.sectionId
      this.markFolder(folder)
    }
    if (target.sectionId !== null) {
      const list = this.sectionItems(target.sectionId).filter((x) => !(x.kind === 'folder' && x.item.id === folderId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'folder', item: folder })
      this.renumberItems(list)
    } else {
      const list = this.topItems(folder.spaceId).filter((x) => !(x.kind === 'folder' && x.item.id === folderId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'folder', item: folder })
      this.renumberItems(list)
    }
  }

  /** Reorders a folder among top-level items in its space, before `before` or last. */
  reorderFolder(folderId: string, before: TopRef | null): void {
    this.placeFolder(folderId, { sectionId: null, ref: before, pos: 'before' })
  }

  /** Reorders a sidebar Space among top-level items in its profile, before/after `ref` or last. */
  placeSection(sectionId: string, ref: ItemRef | null, pos: PlacePos = 'before'): void {
    const sec = this.sections.get(sectionId)
    if (!sec || (ref?.kind === 'section' && ref.id === sectionId)) return
    const list = this.topItems(sec.spaceId).filter((x) => !(x.kind === 'section' && x.item.id === sectionId))
    const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
    list.splice(idx, 0, { kind: 'section', item: sec })
    this.renumberItems(list)
  }

  private renumberItems(
    list: ({ kind: 'section'; item: Section } | { kind: 'folder'; item: Folder } | { kind: 'path'; item: Path })[]
  ): void {
    list.forEach((x, i) => {
      if (x.item.order !== i) {
        x.item.order = i
        if (x.kind === 'section') this.markSection(x.item)
        else if (x.kind === 'folder') this.markFolder(x.item)
        else this.markPath(x.item)
      }
    })
  }

  /** The path you used most recently in a space, to land on after one goes. */
  recentPath(spaceId: string): Path | undefined {
    const set = this.pathsBySpace.get(spaceId)
    if (!set || set.size === 0) return undefined
    let best: Path | undefined
    for (const t of set) {
      if (
        !best ||
        t.lastUsedAt > best.lastUsedAt ||
        (t.lastUsedAt === best.lastUsedAt && (t.order < best.order || (t.order === best.order && t.createdAt > best.createdAt)))
      ) {
        best = t
      }
    }
    return best
  }

  /** All node ids in the subtree rooted at nodeId, including it. */
  subtree(nodeId: string): string[] {
    const node = this.nodes.get(nodeId)
    if (!node) return []
    const pathSet = this.nodesByPath.get(node.pathId)
    if (!pathSet || pathSet.size <= 1) return [nodeId]
    const byParent = new Map<string | null, PathNode[]>()
    for (const n of pathSet) {
      let arr = byParent.get(n.parentId)
      if (!arr) {
        arr = []
        byParent.set(n.parentId, arr)
      }
      arr.push(n)
    }
    const out: string[] = []
    const walk = (id: string) => {
      out.push(id)
      const kids = byParent.get(id)
      if (!kids) return
      if (kids.length > 1) kids.sort((a, b) => a.createdAt - b.createdAt)
      for (const c of kids) walk(c.id)
    }
    walk(nodeId)
    return out
  }

  // ── spaces & paths ────────────────────────────────────────

  ensureSpace(): Space {
    return this.orderedSpaces()[0] ?? this.createSpace('Personal')
  }

  createSpace(name: string): Space {
    const all = this.orderedSpaces()
    const space: Space = {
      id: this.newId(),
      name,
      icon: '',
      hue: SPACE_HUES[all.length % SPACE_HUES.length],
      vivid: 1,
      isolated: false,
      order: (all.at(-1)?.order ?? -1) + 1,
      currentPathId: null,
      createdAt: this.now()
    }
    this.spaces.set(space.id, space)
    this.dirtySpaces.add(space.id)
    return space
  }

  updateSpace(spaceId: string, patch: Partial<Pick<Space, 'name' | 'icon' | 'hue' | 'vivid' | 'isolated'>>): void {
    const space = this.spaces.get(spaceId)
    if (!space) return
    if (patch.name !== undefined) patch.name = patch.name.trim() || space.name
    Object.assign(space, patch)
    this.dirtySpaces.add(spaceId)
  }

  /**
   * Deletes a space and all its paths (not undoable; the UI confirms first).
   * The last space can't be deleted. Returns the removed node ids.
   */
  deleteSpace(spaceId: string): string[] {
    const ordered = this.orderedSpaces()
    if (ordered.length < 2 || !this.spaces.has(spaceId)) return []
    const removed: string[] = []
    const spacePaths = this.pathsInSpace(spaceId)
    const gonePaths = new Set(spacePaths.map((t) => t.id))
    for (const t of spacePaths) {
      for (const n of this.pathNodes(t.id)) {
        this.detours.delete(n.id)
        this.deleteNode(n.id)
        removed.push(n.id)
      }
      this.paths.delete(t.id)
      this.indexDel(this.pathsBySpace, t.spaceId, t)
      this.dirtyPaths.delete(t.id)
      this.deletedPaths.add(t.id)
    }
    for (const f of this.foldersInSpace(spaceId)) {
      this.folders.delete(f.id)
      this.indexDel(this.foldersBySpace, f.spaceId, f)
      this.dirtyFolders.delete(f.id)
      this.deletedFolders.add(f.id)
    }
    for (const sec of this.sectionsInSpace(spaceId)) {
      this.sections.delete(sec.id)
      this.indexDel(this.sectionsBySpace, sec.spaceId, sec)
      this.dirtySections.delete(sec.id)
      this.deletedSections.add(sec.id)
    }
    for (const pin of this.pinsInSpace(spaceId)) {
      this.pins.delete(pin.id)
      this.indexDel(this.pinsBySpace, pin.spaceId, pin)
      this.dirtyPins.delete(pin.id)
      this.deletedPins.add(pin.id)
    }
    // Undo records pointing into this space can no longer be restored.
    this.undoStack = this.undoStack.filter(
      (r) =>
        r.section?.spaceId !== spaceId &&
        !r.folders.some((f) => f.spaceId === spaceId) &&
        !r.paths.some((t) => t.spaceId === spaceId) &&
        !r.prevPathCurrents.some((current) => gonePaths.has(current.pathId))
    )
    for (const r of this.undoStack) if (r.prevPathId && gonePaths.has(r.prevPathId)) r.prevPathId = null
    this.spaces.delete(spaceId)
    this.dirtySpaces.delete(spaceId)
    this.deletedSpaces.add(spaceId)
    if (this.activeSpaceId === spaceId) {
      const i = ordered.findIndex((s) => s.id === spaceId)
      this.switchSpace((ordered[i + 1] ?? ordered[i - 1]).id)
    }
    return removed
  }

  /** Shows another space, back on the path you last had open there. */
  switchSpace(spaceId: string): void {
    const space = this.spaces.get(spaceId)
    if (!space) return
    this.activeSpaceId = spaceId
    const remembered = space.currentPathId ? this.paths.get(space.currentPathId) : undefined
    this.currentPathId = remembered?.spaceId === spaceId ? remembered.id : (this.recentPath(spaceId)?.id ?? null)
  }

  /** Moves a path to another space. You stay where you are. */
  movePath(pathId: string, spaceId: string): void {
    const path = this.paths.get(pathId)
    const target = this.spaces.get(spaceId)
    if (!path || !target || path.spaceId === spaceId) return
    const from = path.spaceId
    path.manualPlacement = true
    path.folderId = null
    path.sectionId = null
    path.order = this.topOrder(spaceId)
    this.indexDel(this.pathsBySpace, from, path)
    path.spaceId = spaceId
    this.indexAdd(this.pathsBySpace, spaceId, path)
    this.markPath(path)
    target.currentPathId = pathId
    this.dirtySpaces.add(spaceId)
    if (this.currentPathId === pathId) {
      this.setCurrentPath(this.recentPath(from)?.id ?? null, from)
    }
  }

  // ── pinned tabs ────────────────────────────────────────────

  pinsInSpace(spaceId: string): Pin[] {
    const set = this.pinsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
  }

  createPin(
    spaceId: string,
    pinnedUrl: string,
    opts?: { title?: string; favicon?: string | null; beforePinId?: string | null }
  ): Pin {
    const list = this.pinsInSpace(spaceId)
    const pin = restingPin({
      id: this.newId(),
      spaceId,
      pinnedUrl,
      url: pinnedUrl,
      title: opts?.title ?? '',
      customTitle: false,
      favicon: opts?.favicon ?? null,
      order: list.length ? list.at(-1)!.order + 1 : 0,
      createdAt: this.now()
    })
    this.pins.set(pin.id, pin)
    this.indexAdd(this.pinsBySpace, pin.spaceId, pin)
    this.markPin(pin)
    if (opts?.beforePinId) this.reorderPin(pin.id, opts.beforePinId)
    return pin
  }

  updatePin(pinId: string, patch: Partial<Pick<Pin, 'url' | 'pinnedUrl' | 'title' | 'customTitle' | 'favicon'>>): void {
    const pin = this.pins.get(pinId)
    if (!pin) return
    if (patch.url !== undefined) pin.url = patch.url
    if (patch.pinnedUrl !== undefined) pin.pinnedUrl = patch.pinnedUrl
    if (patch.title !== undefined) {
      if (patch.customTitle === true) {
        pin.title = patch.title
        pin.customTitle = true
      } else if (!pin.customTitle) {
        pin.title = patch.title
      }
    }
    if (patch.customTitle !== undefined) pin.customTitle = patch.customTitle
    if (patch.favicon !== undefined) pin.favicon = patch.favicon
    this.markPin(pin)
  }

  renamePin(pinId: string, title: string): void {
    const pin = this.pins.get(pinId)
    if (!pin) return
    const clean = title.trim()
    pin.title = clean
    pin.customTitle = !!clean
    this.markPin(pin)
  }

  setPinUrl(pinId: string, pinnedUrl: string): void {
    const pin = this.pins.get(pinId)
    if (!pin || !pinnedUrl) return
    pin.pinnedUrl = pinnedUrl
    pin.url = pinnedUrl
    this.markPin(pin)
  }

  resetPin(pinId: string): Pin | null {
    const pin = this.pins.get(pinId)
    if (!pin) return null
    if (pin.url !== pin.pinnedUrl) {
      pin.url = pin.pinnedUrl
      this.markPin(pin)
    }
    return pin
  }

  removePin(pinId: string): Pin | null {
    const pin = this.pins.get(pinId)
    if (!pin) return null
    this.pins.delete(pinId)
    this.indexDel(this.pinsBySpace, pin.spaceId, pin)
    this.dirtyPins.delete(pinId)
    this.deletedPins.add(pinId)
    return pin
  }

  reorderPin(pinId: string, beforePinId: string | null): void {
    const pin = this.pins.get(pinId)
    if (!pin || pinId === beforePinId) return
    const list = this.pinsInSpace(pin.spaceId).filter((p) => p.id !== pinId)
    const idx = beforePinId ? list.findIndex((p) => p.id === beforePinId) : -1
    list.splice(idx >= 0 ? idx : list.length, 0, pin)
    list.forEach((p, i) => {
      if (p.order !== i) {
        p.order = i
        this.markPin(p)
      }
    })
  }

  movePin(pinId: string, spaceId: string): void {
    const pin = this.pins.get(pinId)
    if (!pin || !this.spaces.has(spaceId) || pin.spaceId === spaceId) return
    const list = this.pinsInSpace(spaceId)
    this.indexDel(this.pinsBySpace, pin.spaceId, pin)
    pin.spaceId = spaceId
    this.indexAdd(this.pinsBySpace, spaceId, pin)
    pin.order = list.length ? list.at(-1)!.order + 1 : 0
    this.markPin(pin)
  }

  // ── sections (sidebar Spaces) ──────────────────────────────

  createSection(spaceId: string, name = 'New space', icon = ''): Section {
    const section: Section = {
      id: this.newId(),
      spaceId,
      name: name.trim() || 'New space',
      icon,
      collapsed: false,
      order: this.topOrder(spaceId),
      createdAt: this.now()
    }
    this.sections.set(section.id, section)
    this.indexAdd(this.sectionsBySpace, section.spaceId, section)
    this.markSection(section)
    return section
  }

  /** Creates a Space right where `pathId` or `folderId` sits and moves it inside. */
  createSectionWith(initial: { pathId?: string; folderId?: string }, name = 'New space', icon = ''): Section | null {
    if (initial.folderId) {
      const folder = this.folders.get(initial.folderId)
      if (!folder) return null
      const top = this.topItems(folder.spaceId)
      const anchor = folder.sectionId
        ? { kind: 'section' as const, id: folder.sectionId }
        : { kind: 'folder' as const, id: folder.id }
      const idx = top.findIndex((x) => x.kind === anchor.kind && x.item.id === anchor.id)
      const next = idx >= 0 ? top[idx + 1] : undefined
      const sec = this.createSection(folder.spaceId, name, icon)
      this.placeSection(sec.id, next ? { kind: next.kind, id: next.item.id } : null, 'before')
      this.placeFolder(folder.id, { sectionId: sec.id, ref: null })
      return sec
    }
    if (initial.pathId) {
      const path = this.paths.get(initial.pathId)
      if (!path) return null
      const top = this.topItems(path.spaceId)
      const secId = this.sectionOfPath(path)
      const anchor: ItemRef = secId
        ? { kind: 'section', id: secId }
        : path.folderId
          ? { kind: 'folder', id: path.folderId }
          : { kind: 'path', id: path.id }
      const idx = top.findIndex((x) => x.kind === anchor.kind && x.item.id === anchor.id)
      const next = idx >= 0 ? top[idx + 1] : undefined
      const sec = this.createSection(path.spaceId, name, icon)
      this.placeSection(sec.id, next ? { kind: next.kind, id: next.item.id } : null, 'before')
      this.placePath(path.id, { folderId: null, sectionId: sec.id, ref: null })
      return sec
    }
    return null
  }

  renameSection(sectionId: string, name: string): void {
    const sec = this.sections.get(sectionId)
    if (!sec) return
    const clean = name.trim()
    if (!clean || clean === sec.name) return
    sec.name = clean
    this.markSection(sec)
  }

  setSectionIcon(sectionId: string, icon: string): void {
    const sec = this.sections.get(sectionId)
    if (!sec || sec.icon === icon) return
    sec.icon = icon
    this.markSection(sec)
  }

  toggleSection(sectionId: string): void {
    const sec = this.sections.get(sectionId)
    if (!sec) return
    sec.collapsed = !sec.collapsed
    this.markSection(sec)
  }

  setSectionCollapsed(sectionId: string, collapsed: boolean): void {
    const sec = this.sections.get(sectionId)
    if (!sec || sec.collapsed === collapsed) return
    sec.collapsed = collapsed
    this.markSection(sec)
  }

  /** Accordion mode: collapses every other sidebar Space in `spaceId`. */
  collapseOtherSections(spaceId: string, exceptSectionId: string): void {
    for (const sec of this.sectionsInSpace(spaceId)) {
      if (sec.id !== exceptSectionId && !sec.collapsed) {
        sec.collapsed = true
        this.markSection(sec)
      }
    }
  }

  /** Moves a Space, its folders, and all its paths to another profile. */
  moveSection(sectionId: string, spaceId: string): void {
    const sec = this.sections.get(sectionId)
    const target = this.spaces.get(spaceId)
    if (!sec || !target || sec.spaceId === spaceId) return
    const from = sec.spaceId
    const folders = this.foldersInSection(sectionId)
    const paths = this.allPathsInSection(sectionId)
    this.rememberMove(sec, folders, spaceId)
    sec.order = this.topOrder(spaceId)
    this.indexDel(this.sectionsBySpace, from, sec)
    sec.spaceId = spaceId
    this.indexAdd(this.sectionsBySpace, spaceId, sec)
    this.markSection(sec)
    for (const f of folders) {
      this.indexDel(this.foldersBySpace, from, f)
      this.removeConflictingDomains(f, spaceId)
      f.spaceId = spaceId
      this.indexAdd(this.foldersBySpace, spaceId, f)
      this.markFolder(f)
    }
    let movedCurrent = false
    for (const t of paths) {
      this.indexDel(this.pathsBySpace, from, t)
      t.spaceId = spaceId
      this.indexAdd(this.pathsBySpace, spaceId, t)
      this.markPath(t)
      if (this.currentPathId === t.id) movedCurrent = true
    }
    if (paths.length) {
      target.currentPathId = paths[0].id
      this.dirtySpaces.add(spaceId)
    }
    if (movedCurrent) {
      this.setCurrentPath(this.recentPath(from)?.id ?? null, from)
    }
  }

  /** Deletes the Space and moves its folders & paths out to the profile's top level right where it stood. */
  ungroupSection(sectionId: string): void {
    const sec = this.sections.get(sectionId)
    if (!sec) return
    const children = this.sectionItems(sectionId)
    const top = this.topItems(sec.spaceId)
    const idx = top.findIndex((x) => x.kind === 'section' && x.item.id === sectionId)
    for (const child of children) {
      child.item.sectionId = null
      if (child.kind === 'folder') this.markFolder(child.item)
      else this.markPath(child.item)
    }
    const nextTop = [...top]
    if (idx >= 0) nextTop.splice(idx, 1, ...children)
    else nextTop.push(...children)
    this.sections.delete(sectionId)
    this.indexDel(this.sectionsBySpace, sec.spaceId, sec)
    this.dirtySections.delete(sectionId)
    this.deletedSections.add(sectionId)
    this.renumberItems(nextTop)
    this.rememberSection(sectionId, () => this.regroup(sec, children, idx))
  }

  /** Reverses the last close, ungroup or move of this Space. False when it can no longer be done. */
  undoSection(sectionId: string): boolean {
    const undo = this.sectionUndos.get(sectionId)
    this.sectionUndos.delete(sectionId)
    return undo?.() ?? false
  }

  private rememberSection(sectionId: string, undo: () => boolean): void {
    this.sectionUndos.delete(sectionId)
    this.sectionUndos.set(sectionId, undo)
    if (this.sectionUndos.size > UNDO_LIMIT) this.sectionUndos.delete(this.sectionUndos.keys().next().value!)
  }

  /** Puts an ungrouped Space back around whatever is still at the top level, where it now stands. */
  private regroup(sec: Section, children: ReturnType<PathEngine['sectionItems']>, wasAt: number): boolean {
    if (this.sections.has(sec.id) || !this.spaces.has(sec.spaceId)) return false
    const top = this.topItems(sec.spaceId)
    const inside = children.filter((c) => top.some((x) => x.item === c.item))
    const first = top.findIndex((x) => inside.some((c) => c.item === x.item))
    const nextTop = top.filter((x) => !inside.some((c) => c.item === x.item))
    this.sections.set(sec.id, sec)
    this.indexAdd(this.sectionsBySpace, sec.spaceId, sec)
    this.deletedSections.delete(sec.id)
    this.markSection(sec)
    nextTop.splice(first >= 0 ? first : Math.max(0, wasAt), 0, { kind: 'section', item: sec })
    for (const child of inside) {
      child.item.sectionId = sec.id
      if (child.kind === 'folder') this.markFolder(child.item)
      else this.markPath(child.item)
    }
    this.renumberItems(nextTop)
    this.renumberItems(inside)
    return true
  }

  /** Moving drops filing rules the other profile already has, so undo keeps a copy of them. */
  private rememberMove(sec: Section, folders: Folder[], to: string): void {
    const from = sec.spaceId
    const wasAt = this.topItems(from).findIndex((x) => x.item === sec)
    const rules = folders.map((f) => ({ id: f.id, domains: f.domains && [...f.domains] }))
    const currents = [from, to].map((id) => ({ id, pathId: this.spaces.get(id)?.currentPathId ?? null }))
    const current = this.allPathsInSection(sec.id).some((t) => t.id === this.currentPathId) ? this.currentPathId : null
    this.rememberSection(sec.id, () => {
      if (this.sections.get(sec.id) !== sec || sec.spaceId !== to || !this.spaces.has(from)) return false
      const showing = this.currentPathId
      this.moveSection(sec.id, from)
      this.sectionUndos.delete(sec.id)
      for (const rule of rules) {
        const f = this.folders.get(rule.id)
        if (!f || f.sectionId !== sec.id || !rule.domains) continue
        const taken = new Set(this.foldersInSpace(from).flatMap((x) => (x === f ? [] : x.domains ?? [])))
        f.domains = rule.domains.filter((d) => !taken.has(d))
        this.markFolder(f)
      }
      const top = this.topItems(from).filter((x) => x.item !== sec)
      top.splice(Math.max(0, wasAt), 0, { kind: 'section', item: sec })
      this.renumberItems(top)
      for (const { id, pathId } of currents) {
        const space = this.spaces.get(id)
        if (!space) continue
        space.currentPathId = pathId && this.paths.get(pathId)?.spaceId === id ? pathId : null
        this.dirtySpaces.add(id)
      }
      const back = current ?? showing
      if (back && this.paths.has(back)) this.setCurrentPath(back)
      return true
    })
  }

  /** Closes a Space and all folders/paths inside it (undoable in one step if it had pages). Returns removed node ids. */
  closeSection(sectionId: string): string[] {
    const sec = this.sections.get(sectionId)
    if (!sec) return []
    const folders = this.foldersInSection(sectionId)
    const paths = this.allPathsInSection(sectionId)
    const record: ClosedRecord = {
      label: sec.name || 'Space',
      section: { ...sec },
      folders: folders.map((f) => ({ ...f })),
      paths: [],
      nodes: [],
      reparented: [],
      prevPathId: this.currentPathId,
      prevNodeId: this.currentNode?.id ?? null,
      prevPathCurrents: []
    }
    const removedNodes: string[] = []
    let closedCurrent = false
    for (const t of paths) {
      record.paths.push({ ...t })
      for (const n of this.pathNodes(t.id)) {
        this.revertDetour(n.id)
        record.nodes.push(n)
        this.deleteNode(n.id)
        removedNodes.push(n.id)
      }
      this.paths.delete(t.id)
      this.indexDel(this.pathsBySpace, t.spaceId, t)
      this.deletedPaths.add(t.id)
      this.dirtyPaths.delete(t.id)
      if (this.currentPathId === t.id) closedCurrent = true
    }
    for (const f of folders) {
      this.folders.delete(f.id)
      this.indexDel(this.foldersBySpace, f.spaceId, f)
      this.deletedFolders.add(f.id)
      this.dirtyFolders.delete(f.id)
    }
    this.sections.delete(sectionId)
    this.indexDel(this.sectionsBySpace, sec.spaceId, sec)
    this.dirtySections.delete(sectionId)
    this.deletedSections.add(sectionId)
    if (closedCurrent) {
      this.setCurrentPath(this.recentPath(sec.spaceId)?.id ?? null, sec.spaceId)
    }
    if (record.nodes.length) this.pushRecord(record)
    const fellTo = this.currentPathId
    this.rememberSection(sectionId, () => {
      if (this.sections.has(sectionId) || !this.spaces.has(sec.spaceId)) return false
      if (record.nodes.length) {
        // Already reopened with ⇧⌘T, or pushed out by newer closes.
        const at = this.undoStack.indexOf(record)
        if (at < 0) return false
        this.undoStack.splice(at, 1)
      }
      // Only go back to the closed page if nothing else was opened since.
      if (!closedCurrent || this.currentPathId !== fellTo) record.prevPathId = this.currentPathId
      this.restoreRecord(record)
      return true
    })
    return removedNodes
  }

  // ── folders ────────────────────────────────────────────────

  createFolder(spaceId: string, name = 'New folder', sectionId: string | null = null): Folder {
    const validSec = sectionId && this.sections.get(sectionId)?.spaceId === spaceId ? sectionId : null
    if (validSec) this.setSectionCollapsed(validSec, false)
    const folder: Folder = {
      id: this.newId(),
      spaceId,
      sectionId: validSec,
      name: name.trim() || 'New folder',
      icon: '',
      collapsed: false,
      order: validSec ? this.topOrderInSection(validSec) : this.topOrder(spaceId),
      createdAt: this.now()
    }
    this.folders.set(folder.id, folder)
    this.indexAdd(this.foldersBySpace, folder.spaceId, folder)
    this.markFolder(folder)
    return folder
  }

  /** Creates a folder right where `pathId` sits and moves the path into it. */
  createFolderWithPath(pathId: string, name = 'New folder'): Folder | null {
    const path = this.paths.get(pathId)
    if (!path) return null
    const spaceId = path.spaceId
    const secId = this.sectionOfPath(path)
    const siblings = secId ? this.sectionItems(secId) : this.topItems(spaceId)
    const anchor: ItemRef = path.folderId
      ? { kind: 'folder', id: path.folderId }
      : { kind: 'path', id: pathId }
    const idx = siblings.findIndex((x) => x.kind === anchor.kind && x.item.id === anchor.id)
    const next = idx >= 0 ? siblings[idx + 1] : undefined
    const folder = this.createFolder(spaceId, name, secId)
    this.placeFolder(folder.id, {
      sectionId: secId,
      ref: next ? { kind: next.kind, id: next.item.id } : null,
      pos: 'before'
    })
    this.movePathToFolder(pathId, folder.id, null)
    return folder
  }

  private removeConflictingDomains(folder: Folder, spaceId: string): void {
    const taken = new Set(this.foldersInSpace(spaceId).flatMap(f => f.domains ?? []))
    if (folder.domains) folder.domains = folder.domains.filter(domain => !taken.has(domain))
  }

  markManualPlacement(path: Path): void {
    path.manualPlacement = true
    this.markPath(path)
  }

  saveFolderDomains(folderId: string, domains: string[], moveExisting: boolean): string | null {
    const folder = this.folders.get(folderId)
    if (!folder || folder.spaceId !== this.activeSpace.id) return 'Folder is no longer available.'
    const folders = this.foldersInSpace(folder.spaceId)
    const error = ruleError(domains, folders, folder)
    if (error) return error
    folder.domains = [...new Set(domains)]
    this.markFolder(folder)
    if (moveExisting) {
      const paths = this.pathsInSpace(folder.spaceId).map(path => ({
        ...path, nodes: this.pathNodes(path.id).map(n => this.pathEntry(n))
      }))
      for (const path of existingMatches(paths, folders, folder)) {
        this.filePath(this.paths.get(path.id)!, folder, 'bottom')
      }
    }
    return null
  }

  private filePath(path: Path, folder: Folder, position: 'top' | 'bottom'): void {
    path.order = position === 'top' ? this.topOrderInFolder(folder.id) : this.bottomOrderInFolder(folder.id)
    path.folderId = folder.id
    path.sectionId = null
    this.markPath(path)
  }

  private lastFiling?: { id: string; path: Path; folder: Folder; previous: Pick<Path, 'folderId' | 'sectionId' | 'order'> }

  // Only called when opening a new root, never on subsequent navigation or restore.
  autoFile(node: PathNode, position: 'top' | 'bottom') {
    const path = this.paths.get(node.pathId)
    if (!path || path.manualPlacement || node.parentId || this.pathNodes(path.id).length !== 1) return
    const folder = destination(node.url, this.foldersInSpace(path.spaceId))
    if (!folder || path.folderId === folder.id) return
    const { folderId, sectionId, order } = path
    const id = this.newId()
    this.lastFiling = { id, path, folder, previous: { folderId, sectionId, order } }
    this.filePath(path, folder, position)
    return { id, name: folder.name }
  }

  undoFiling(id: string): void {
    if (this.lastFiling?.id !== id) return
    const { path, folder, previous } = this.lastFiling
    this.lastFiling = undefined
    if (this.paths.get(path.id) !== path || path.manualPlacement || path.folderId !== folder.id) return
    if (previous.folderId && this.folders.get(previous.folderId)?.spaceId !== path.spaceId) previous.folderId = null
    if (previous.sectionId && this.sections.get(previous.sectionId)?.spaceId !== path.spaceId) previous.sectionId = null
    Object.assign(path, previous)
    this.markManualPlacement(path)
  }

  renameFolder(folderId: string, name: string): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    const clean = name.trim()
    if (!clean || clean === folder.name) return
    folder.name = clean
    this.markFolder(folder)
  }

  setFolderIcon(folderId: string, icon: string): void {
    const folder = this.folders.get(folderId)
    if (!folder || folder.icon === icon) return
    folder.icon = icon
    this.markFolder(folder)
  }

  toggleFolder(folderId: string): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    folder.collapsed = !folder.collapsed
    this.markFolder(folder)
  }

  setFolderCollapsed(folderId: string, collapsed: boolean): void {
    const folder = this.folders.get(folderId)
    if (!folder || folder.collapsed === collapsed) return
    folder.collapsed = collapsed
    this.markFolder(folder)
  }

  /** Moves a folder and all its paths to another space. You stay where you are. */
  moveFolder(folderId: string, spaceId: string): void {
    const folder = this.folders.get(folderId)
    const target = this.spaces.get(spaceId)
    if (!folder || !target || folder.spaceId === spaceId) return
    const from = folder.spaceId
    const paths = this.pathsInFolder(folderId)
    folder.sectionId = null
    folder.order = this.topOrder(spaceId)
    this.indexDel(this.foldersBySpace, from, folder)
    this.removeConflictingDomains(folder, spaceId)
    folder.spaceId = spaceId
    this.indexAdd(this.foldersBySpace, spaceId, folder)
    this.markFolder(folder)
    let movedCurrent = false
    for (const t of paths) {
      this.indexDel(this.pathsBySpace, from, t)
      t.spaceId = spaceId
      this.indexAdd(this.pathsBySpace, spaceId, t)
      this.markPath(t)
      if (this.currentPathId === t.id) movedCurrent = true
    }
    if (paths.length) {
      target.currentPathId = paths[0].id
      this.dirtySpaces.add(spaceId)
    }
    if (movedCurrent) {
      this.setCurrentPath(this.recentPath(from)?.id ?? null, from)
    }
  }

  /** Deletes the folder and moves its paths out right where it stood (in its Space or top level). */
  ungroupFolder(folderId: string): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    const paths = this.pathsInFolder(folderId)
    const secId = folder.sectionId
    const siblings = secId ? this.sectionItems(secId) : this.topItems(folder.spaceId)
    const idx = siblings.findIndex((x) => x.kind === 'folder' && x.item.id === folderId)
    for (const t of paths) {
      t.folderId = null
      t.sectionId = secId
      this.markPath(t)
    }
    const nextList = [...siblings]
    if (idx >= 0) nextList.splice(idx, 1, ...paths.map((item) => ({ kind: 'path' as const, item })))
    else nextList.push(...paths.map((item) => ({ kind: 'path' as const, item })))
    this.folders.delete(folderId)
    this.indexDel(this.foldersBySpace, folder.spaceId, folder)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    this.renumberItems(nextList)
  }

  /** Closes a folder and all paths inside it (undoable if it contained any pages). Returns removed node ids. */
  closeFolder(folderId: string): string[] {
    const folder = this.folders.get(folderId)
    if (!folder) return []
    const paths = this.pathsInFolder(folderId)
    const record: ClosedRecord = {
      label: folder.name || 'Folder',
      section: null,
      folders: [{ ...folder }],
      paths: [],
      nodes: [],
      reparented: [],
      prevPathId: this.currentPathId,
      prevNodeId: this.currentNode?.id ?? null,
      prevPathCurrents: []
    }
    const removedNodes: string[] = []
    let closedCurrent = false
    for (const t of paths) {
      record.paths.push({ ...t })
      for (const n of this.pathNodes(t.id)) {
        this.revertDetour(n.id)
        record.nodes.push(n)
        this.deleteNode(n.id)
        removedNodes.push(n.id)
      }
      this.paths.delete(t.id)
      this.indexDel(this.pathsBySpace, t.spaceId, t)
      this.deletedPaths.add(t.id)
      this.dirtyPaths.delete(t.id)
      if (this.currentPathId === t.id) closedCurrent = true
    }
    this.folders.delete(folderId)
    this.indexDel(this.foldersBySpace, folder.spaceId, folder)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    if (closedCurrent) {
      this.setCurrentPath(this.recentPath(folder.spaceId)?.id ?? null, folder.spaceId)
    }
    if (record.nodes.length) this.pushRecord(record)
    return removedNodes
  }

  createPath(
    spaceId: string,
    folderId: string | null = null,
    opts?: { position?: 'top' | 'bottom'; sectionId?: string | null; background?: boolean }
  ): Path {
    const folder = folderId ? this.folders.get(folderId) : undefined
    const validFolder = folder && folder.spaceId === spaceId ? folder.id : null
    const sec = !validFolder && opts?.sectionId ? this.sections.get(opts.sectionId) : undefined
    const validSec = sec && sec.spaceId === spaceId ? sec.id : null
    if (validFolder) {
      this.setFolderCollapsed(validFolder, false)
      if (folder!.sectionId) this.setSectionCollapsed(folder!.sectionId, false)
    } else if (validSec) {
      this.setSectionCollapsed(validSec, false)
    }
    const path = this.makePath(spaceId, validFolder, opts?.position ?? 'top', validSec)
    if (!opts?.background) this.setCurrentPath(path.id)
    return path
  }

  private makePath(
    spaceId: string,
    folderId: string | null = null,
    position: 'top' | 'bottom' = 'top',
    sectionId: string | null = null
  ): Path {
    const t = this.now()
    const order = folderId
      ? position === 'bottom'
        ? this.bottomOrderInFolder(folderId)
        : this.topOrderInFolder(folderId)
      : sectionId
        ? position === 'bottom'
          ? this.bottomOrderInSection(sectionId)
          : this.topOrderInSection(sectionId)
        : position === 'bottom'
          ? this.bottomOrder(spaceId)
          : this.topOrder(spaceId)
    const path: Path = {
      id: this.newId(),
      spaceId,
      sectionId: folderId ? null : sectionId,
      folderId,
      title: '',
      customTitle: false,
      collapsed: false,
      currentNodeId: null,
      createdAt: t,
      lastUsedAt: t,
      order
    }
    this.paths.set(path.id, path)
    this.indexAdd(this.pathsBySpace, path.spaceId, path)
    this.markPath(path)
    return path
  }

  renamePath(pathId: string, title: string): void {
    const path = this.paths.get(pathId)
    if (!path) return
    const clean = title.trim()
    if (clean) {
      path.title = clean
      path.customTitle = true
    } else {
      // Clearing the name hands it back to auto-titling.
      path.customTitle = false
      const root = this.children(null, pathId)[0]
      path.title = root?.title ?? ''
    }
    this.markPath(path)
  }

  togglePath(pathId: string): void {
    const path = this.paths.get(pathId)
    if (!path) return
    path.collapsed = !path.collapsed
    this.markPath(path)
  }

  // ── nodes ──────────────────────────────────────────────────

  /** Adds a page to a path. `focus` makes it the current page. */
  addNode(pathId: string, parentId: string | null, url: string, opts: { focus: boolean }): PathNode {
    const t = this.now()
    const node: PathNode = {
      id: this.newId(),
      pathId,
      parentId,
      url,
      title: '',
      favicon: null,
      scrollY: 0,
      createdAt: t,
      lastVisitedAt: opts.focus ? t : 0
    }
    this.nodes.set(node.id, node)
    this.indexAdd(this.nodesByPath, node.pathId, node)
    this.dirtyNodes.add(node.id)
    if (opts.focus) this.select(node.id)
    return node
  }

  /**
   * Duplicates a page: a top page becomes a new path right below this one;
   * a nested page becomes a sibling under the same parent. Focuses the copy.
   */
  duplicateNode(nodeId: string): PathNode | null {
    const node = this.nodes.get(nodeId)
    const path = node && this.paths.get(node.pathId)
    if (!node || !path) return null
    let targetPathId = path.id
    if (node.parentId === null) {
      const slot = this.afterPathTarget(path.id)
      const copyPath = this.createPath(path.spaceId, slot.folderId, { sectionId: slot.sectionId })
      this.placePath(copyPath.id, {
        folderId: slot.folderId,
        sectionId: slot.sectionId,
        ref: slot.before,
        pos: 'before'
      })
      targetPathId = copyPath.id
    }
    const copy = this.addNode(targetPathId, node.parentId, node.url, { focus: true })
    if (node.title || node.favicon) {
      this.updateNode(copy.id, { title: node.title, favicon: node.favicon })
    }
    return copy
  }

  select(nodeId: string): PathNode | null {
    const node = this.nodes.get(nodeId)
    const path = node && this.paths.get(node.pathId)
    if (!node || !path) return null
    const t = this.now()
    node.lastVisitedAt = t
    path.currentNodeId = node.id
    path.lastUsedAt = t
    if (path.folderId) this.setFolderCollapsed(path.folderId, false)
    const secId = this.sectionOfPath(path)
    if (secId) this.setSectionCollapsed(secId, false)
    this.setCurrentPath(path.id)
    this.dirtyNodes.add(node.id)
    this.markPath(path)
    return node
  }

  selectPath(pathId: string): void {
    const path = this.paths.get(pathId)
    if (!path) return
    this.setCurrentPath(pathId)
  }

  setKeepLoaded(nodeId: string, keep: boolean): void {
    const node = this.nodes.get(nodeId)
    if (!node) return
    node.keepLoaded = keep
    this.dirtyNodes.add(nodeId)
  }

  updateNode(nodeId: string, patch: Partial<Pick<PathNode, 'url' | 'title' | 'favicon' | 'scrollY'>>): void {
    const node = this.nodes.get(nodeId)
    if (!node) return
    if (this.detours.has(nodeId)) {
      // Mid-flow the row keeps its original title and icon.
      patch = { url: patch.url }
      if (patch.url === undefined) return
    }
    Object.assign(node, patch)
    this.dirtyNodes.add(node.id)
    if (node.parentId === null && patch.title !== undefined) {
      const path = this.paths.get(node.pathId)
      if (path && !path.customTitle) {
        const root = this.children(null, path.id)[0]
        if (root?.id === node.id) {
          path.title = node.title
          this.markPath(path)
        }
      }
    }
  }

  // ── detours (sign-in / payment flows) ──────────────────────

  inDetour(nodeId: string): boolean {
    return this.detours.has(nodeId)
  }

  get detourNodeIds(): string[] {
    return [...this.detours.keys()]
  }

  /** Keep temporary sign-in URLs out of the sidebar, saved session and exports. */
  pathEntry(node: PathNode): PathNode {
    const original = this.detours.get(node.id)
    return original ? { ...node, ...original } : node
  }

  /** Remember where the node was before the flow started. */
  startDetour(nodeId: string): void {
    const n = this.nodes.get(nodeId)
    if (!n || this.detours.has(nodeId)) return
    this.detours.set(nodeId, { url: n.url, title: n.title, favicon: n.favicon })
  }

  /** The flow finished: the node keeps the page it landed on. */
  endDetour(nodeId: string): void {
    if (this.detours.delete(nodeId)) this.dirtyNodes.add(nodeId)
  }

  /** The flow was abandoned: put the original page back. Returns its url. */
  revertDetour(nodeId: string): string | null {
    const orig = this.detours.get(nodeId)
    const n = this.nodes.get(nodeId)
    this.detours.delete(nodeId)
    if (!orig || !n) return null
    Object.assign(n, orig)
    this.dirtyNodes.add(nodeId)
    return orig.url
  }

  revertAllDetours(): void {
    for (const id of [...this.detours.keys()]) this.revertDetour(id)
  }

  // ── moving ─────────────────────────────────────────────────

  /**
   * Drag and drop: moves a page and its branch under `parentId`, in any path
   * of the same space. `null` makes it the top page of a new path, placed
   * before `beforePathId` (or last). A path
   * left with no pages goes. The page on screen stays on screen. Returns
   * false when the move is impossible or changes nothing.
   */
  moveNode(
    nodeId: string,
    parentId: string | null,
    beforePathId: string | null = null,
    opts?: {
      folderId?: string | null
      sectionId?: string | null
      beforeFolderId?: string | null
      ref?: ItemRef | null
      pos?: PlacePos
    }
  ): boolean {
    const node = this.nodes.get(nodeId)
    const source = node && this.paths.get(node.pathId)
    if (!node || !source || parentId === node.parentId) return false
    const branch = this.subtree(nodeId)
    if (parentId && (branch.includes(parentId) || !this.nodes.has(parentId))) return false
    if (!parentId && this.pathNodes(source.id).length === branch.length) return false

    const target = parentId ? this.paths.get(this.nodes.get(parentId)!.pathId)! : this.makePath(source.spaceId)
    if (!parentId) {
      if (opts?.ref !== undefined || opts?.sectionId !== undefined) {
        this.placePath(target.id, {
          folderId: opts.folderId ?? null,
          sectionId: opts.sectionId ?? null,
          ref: opts.ref ?? (beforePathId ? { kind: 'path', id: beforePathId } : null),
          pos: opts.pos ?? 'before'
        })
      } else if (opts?.beforeFolderId) {
        this.movePathToFolder(target.id, null, { kind: 'folder', id: opts.beforeFolderId })
      } else if (opts?.folderId !== undefined) {
        this.movePathToFolder(
          target.id,
          opts.folderId,
          beforePathId ? { kind: 'path', id: beforePathId } : null
        )
      } else {
        this.reorderPath(target.id, beforePathId)
      }
    }
    const onScreen = this.currentPathId === source.id && branch.includes(source.currentNodeId ?? '')
    const movedCurrent = branch.includes(source.currentNodeId ?? '') ? source.currentNodeId : null

    const oldParent = node.parentId
    for (const id of branch) {
      const moved = this.nodes.get(id)!
      if (moved.pathId !== target.id) {
        this.indexDel(this.nodesByPath, moved.pathId, moved)
        moved.pathId = target.id
        this.indexAdd(this.nodesByPath, target.id, moved)
      }
      this.dirtyNodes.add(id)
    }
    node.parentId = parentId

    if (target !== source) {
      // The source path falls back to where the page hung from.
      if (movedCurrent) source.currentNodeId = oldParent ?? this.pathNodes(source.id).at(-1)?.id ?? null
      if (movedCurrent && (onScreen || !target.currentNodeId)) target.currentNodeId = movedCurrent
      if (!target.currentNodeId) target.currentNodeId = nodeId
      this.markPath(source)
      this.markPath(target)
    }

    for (const t of [source, target]) {
      if (!t.customTitle) t.title = this.children(null, t.id)[0]?.title || t.title
    }

    if (!this.pathNodes(source.id).length) {
      this.paths.delete(source.id)
      this.indexDel(this.pathsBySpace, source.spaceId, source)
      this.dirtyPaths.delete(source.id)
      this.deletedPaths.add(source.id)
      if (this.currentPathId === source.id && !onScreen) {
        this.setCurrentPath(this.recentPath(source.spaceId)?.id ?? null, source.spaceId)
      }
    }
    if (onScreen) this.setCurrentPath(target.id)
    return true
  }

  // ── closing & undo ─────────────────────────────────────────

  /**
   * Closes a node. `'page'` removes only the node: its oldest child takes its
   * place and the other children move under that heir, so closing a path's
   * top page keeps the path. `'branch'` removes the node and its subtree.
   */
  closeNode(nodeId: string, mode: CloseMode): void {
    const node = this.nodes.get(nodeId)
    const path = node && this.paths.get(node.pathId)
    if (!node || !path) return

    const record = this.beginRecord(node.title || node.url, path)
    this.closeNodeInto(node, path, mode, record)
    this.pushRecord(record)
  }

  private closeNodeInto(node: PathNode, path: Path, mode: CloseMode, record: ClosedRecord): void {
    const nodeId = node.id
    const removed = mode === 'page' ? [nodeId] : this.subtree(nodeId)
    removed.forEach((id) => this.revertDetour(id))

    let heir: PathNode | undefined
    if (mode === 'page') {
      const [first, ...rest] = this.children(nodeId, path.id)
      heir = first
      const moves: [PathNode, string | null][] = first
        ? [[first, node.parentId], ...rest.map((c): [PathNode, string | null] => [c, first.id])]
        : []
      for (const [c, parentId] of moves) {
        record.reparented.push({ id: c.id, parentId: c.parentId })
        c.parentId = parentId
        this.dirtyNodes.add(c.id)
      }
    }

    if (path.currentNodeId && removed.includes(path.currentNodeId)) {
      path.currentNodeId =
        node.parentId ??
        heir?.id ??
        this.children(null, path.id).find((r) => r.id !== nodeId)?.id ??
        null
      this.markPath(path)
    }

    for (const id of removed) {
      record.nodes.push(this.nodes.get(id)!)
      this.deleteNode(id)
    }

    // The top page may have changed: re-title from the new first root.
    if (!path.customTitle) {
      path.title = this.children(null, path.id)[0]?.title ?? path.title
      this.markPath(path)
    }
  }

  closePath(pathId: string): void {
    const path = this.paths.get(pathId)
    if (!path) return
    const nodes = this.pathNodes(pathId)
    for (const n of nodes) this.revertDetour(n.id)
    const record = this.beginRecord(path.title || 'Path', path)
    record.paths.push({ ...path })
    for (const n of nodes) {
      record.nodes.push(n)
      this.deleteNode(n.id)
    }
    this.paths.delete(pathId)
    this.indexDel(this.pathsBySpace, path.spaceId, path)
    this.deletedPaths.add(pathId)
    this.dirtyPaths.delete(pathId)
    if (this.currentPathId === pathId) {
      this.setCurrentPath(this.recentPath(path.spaceId)?.id ?? null, path.spaceId)
    }
    // A path that never opened a page has nothing worth bringing back.
    if (record.nodes.length) this.pushRecord(record)
  }

  resolveSelection(rowIds: readonly string[]) {
    const groups = new Map<Path, PathNode[]>()
    const folders: Folder[] = []
    for (const id of new Set(rowIds)) {
      const folder = this.folders.get(id)
      if (folder) {
        folders.push(folder)
        continue
      }
      const node = this.nodes.get(id)
      const path = node && this.paths.get(node.pathId)
      if (!node || !path) continue
      const group = groups.get(path)
      if (group) group.push(node)
      else groups.set(path, [node])
    }
    // A folder includes collapsed and empty paths. Replace overlapping tab selections.
    for (const folder of folders) {
      for (const path of this.pathsInFolder(folder.id)) groups.set(path, this.pathNodes(path.id))
    }
    return { folders, groups }
  }

  closeSelection(rowIds: readonly string[]): string[] {
    const { folders, groups } = this.resolveSelection(rowIds)
    const paths = [...groups.keys()]
    if (!paths.length && !folders.length) return []
    const activePath = paths.find((p) => p.id === this.currentPathId)
    const record = this.beginRecord('')
    record.folders = folders.map((folder) => ({ ...folder }))
    record.prevPathCurrents = paths.map((path) => ({ pathId: path.id, nodeId: path.currentNodeId }))
    const removedNodeIds: string[] = []
    const affectedSpaces = new Set<string>()
    let closedCurrent = false

    for (const [path, nodes] of groups) {
      if (nodes.length !== (this.nodesByPath.get(path.id)?.size ?? 0)) {
        for (const node of nodes) {
          this.closeNodeInto(node, path, 'page', record)
          removedNodeIds.push(node.id)
        }
        continue
      }
      for (const n of nodes) this.revertDetour(n.id)
      record.paths.push({ ...path })
      for (const n of nodes) {
        record.nodes.push(n)
        removedNodeIds.push(n.id)
        this.deleteNode(n.id)
      }
      this.paths.delete(path.id)
      this.indexDel(this.pathsBySpace, path.spaceId, path)
      this.deletedPaths.add(path.id)
      this.dirtyPaths.delete(path.id)
      if (this.currentPathId === path.id) closedCurrent = true
      affectedSpaces.add(path.spaceId)
    }

    for (const folder of folders) {
      this.folders.delete(folder.id)
      this.indexDel(this.foldersBySpace, folder.spaceId, folder)
      this.dirtyFolders.delete(folder.id)
      this.deletedFolders.add(folder.id)
    }
    if (closedCurrent && activePath) {
      this.setCurrentPath(this.recentPath(activePath.spaceId)?.id ?? null, activePath.spaceId)
    }
    for (const spId of affectedSpaces) {
      const sp = this.spaces.get(spId)
      if (sp && sp.currentPathId && !this.paths.has(sp.currentPathId)) {
        this.setCurrentPath(this.recentPath(spId)?.id ?? null, spId)
      }
    }

    record.label = folders.length
      ? `${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}, ${record.nodes.length} ${record.nodes.length === 1 ? 'tab' : 'tabs'}`
      : record.nodes.length === 1 ? record.nodes[0].title || record.nodes[0].url : `${record.nodes.length} tabs`
    this.pushRecord(record)
    return removedNodeIds
  }

  get canUndoClose(): boolean {
    return this.undoStack.length > 0
  }

  /** Reverses the most recent close. Returns the restored current node id. */
  undoClose(): string | null {
    const r = this.undoStack.pop()
    return r ? this.restoreRecord(r) : null
  }

  private restoreRecord(r: ClosedRecord): string | null {
    if (r.section) {
      this.sections.set(r.section.id, r.section)
      this.indexAdd(this.sectionsBySpace, r.section.spaceId, r.section)
      this.deletedSections.delete(r.section.id)
      this.markSection(r.section)
    }
    for (const f of r.folders) {
      if (f.sectionId && !this.sections.has(f.sectionId)) f.sectionId = null
      this.removeConflictingDomains(f, f.spaceId)
      this.folders.set(f.id, f)
      this.indexAdd(this.foldersBySpace, f.spaceId, f)
      this.deletedFolders.delete(f.id)
      this.markFolder(f)
    }
    for (const t of r.paths) {
      if (t.folderId && !this.folders.has(t.folderId)) t.folderId = null
      if (t.sectionId && !this.sections.has(t.sectionId)) t.sectionId = null
      this.paths.set(t.id, t)
      this.indexAdd(this.pathsBySpace, t.spaceId, t)
      this.deletedPaths.delete(t.id)
      this.markPath(t)
    }
    for (const n of r.nodes) {
      this.nodes.set(n.id, n)
      this.indexAdd(this.nodesByPath, n.pathId, n)
      this.deletedNodes.delete(n.id)
      this.dirtyNodes.add(n.id)
    }
    for (const { id, parentId } of r.reparented.reverse()) {
      const n = this.nodes.get(id)
      if (n) {
        n.parentId = parentId
        this.dirtyNodes.add(id)
      }
    }
    for (const current of r.prevPathCurrents) {
      const t = this.paths.get(current.pathId)
      if (t) {
        t.currentNodeId = current.nodeId
        if (!t.customTitle) t.title = this.children(null, t.id)[0]?.title ?? t.title
        this.markPath(t)
      }
    }
    this.setCurrentPath(r.prevPathId)
    return r.prevNodeId
  }

  peekUndoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null
  }

  // ── persistence hooks ──────────────────────────────────────

  hasChanges(): boolean {
    return (
      this.dirtySpaces.size > 0 ||
      this.deletedSpaces.size > 0 ||
      this.dirtyPins.size > 0 ||
      this.deletedPins.size > 0 ||
      this.dirtySections.size > 0 ||
      this.deletedSections.size > 0 ||
      this.dirtyFolders.size > 0 ||
      this.deletedFolders.size > 0 ||
      this.dirtyPaths.size > 0 ||
      this.deletedPaths.size > 0 ||
      this.dirtyNodes.size > 0 ||
      this.deletedNodes.size > 0
    )
  }

  drainChanges(): Changes {
    const c: Changes = {
      spaces: [...this.dirtySpaces].map((id) => this.spaces.get(id)!).filter(Boolean),
      deletedSpaceIds: [...this.deletedSpaces],
      pins: [...this.dirtyPins].map((id) => this.pins.get(id)!).filter(Boolean),
      deletedPinIds: [...this.deletedPins],
      sections: [...this.dirtySections].map((id) => this.sections.get(id)!).filter(Boolean),
      deletedSectionIds: [...this.deletedSections],
      folders: [...this.dirtyFolders].map((id) => this.folders.get(id)!).filter(Boolean),
      deletedFolderIds: [...this.deletedFolders],
      paths: [...this.dirtyPaths].map((id) => this.paths.get(id)!).filter(Boolean),
      nodes: [...this.dirtyNodes].map((id) => this.nodes.get(id)!).filter(Boolean).map(node => this.pathEntry(node)),
      deletedPathIds: [...this.deletedPaths],
      deletedNodeIds: [...this.deletedNodes]
    }
    this.dirtySpaces.clear()
    this.deletedSpaces.clear()
    this.dirtyPins.clear()
    this.deletedPins.clear()
    this.dirtySections.clear()
    this.deletedSections.clear()
    this.dirtyFolders.clear()
    this.deletedFolders.clear()
    this.dirtyPaths.clear()
    this.dirtyNodes.clear()
    this.deletedPaths.clear()
    this.deletedNodes.clear()
    return c
  }

  // ── internals ──────────────────────────────────────────────

  private beginRecord(label: string, path?: Path): ClosedRecord {
    return {
      label,
      section: null,
      folders: [],
      paths: [],
      nodes: [],
      reparented: [],
      prevPathId: this.currentPathId,
      prevNodeId: this.currentNode?.id ?? null,
      prevPathCurrents: path ? [{ pathId: path.id, nodeId: path.currentNodeId }] : []
    }
  }

  private pushRecord(r: ClosedRecord): void {
    this.undoStack.push(r)
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift()
  }

  private deleteNode(id: string): void {
    const existing = this.nodes.get(id)
    if (existing) this.indexDel(this.nodesByPath, existing.pathId, existing)
    this.nodes.delete(id)
    this.dirtyNodes.delete(id)
    this.deletedNodes.add(id)
  }

  /**
   * The one place the current path changes. Keeps the active space and
   * each space's "last path" in sync. `spaceId` is needed when id is null.
   */
  private setCurrentPath(id: string | null, spaceId?: string): void {
    this.currentPathId = id
    const sid = (id ? this.paths.get(id)?.spaceId : spaceId) ?? null
    if (!sid) return
    this.activeSpaceId = sid
    const space = this.spaces.get(sid)
    if (space && space.currentPathId !== id) {
      space.currentPathId = id
      this.dirtySpaces.add(sid)
    }
  }

  private markPin(p: Pin): void {
    this.dirtyPins.add(p.id)
  }

  private markSection(s: Section): void {
    this.dirtySections.add(s.id)
  }

  private markFolder(f: Folder): void {
    this.dirtyFolders.add(f.id)
  }

  private markPath(t: Path): void {
    this.dirtyPaths.add(t.id)
  }
}
