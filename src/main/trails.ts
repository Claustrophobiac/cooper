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
  type Trail,
  type TrailNode
} from '../shared/types'

export type TopRef = ItemRef

/** Everything a close removed or moved, so it can be put back. */
interface ClosedRecord {
  label: string
  section: Section | null
  folders: Folder[]
  trails: Trail[]
  nodes: TrailNode[]
  reparented: { id: string; parentId: string | null }[]
  prevTrailId: string | null
  prevNodeId: string | null
  prevTrailCurrent: { trailId: string; nodeId: string | null } | null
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
  trails: Trail[]
  nodes: TrailNode[]
  deletedTrailIds: string[]
  deletedNodeIds: string[]
}

export interface EngineData {
  spaces: Space[]
  pins?: Pin[]
  sections?: Section[]
  folders?: Folder[]
  trails: Trail[]
  nodes: TrailNode[]
  currentTrailId?: string | null
  activeSpaceId?: string | null
}

export interface RemoteApplyResult {
  changed: boolean
  applied: Changes
  removedNodeIds: string[]
  removedPinIds: string[]
  activeChanged: boolean
}

const UNDO_LIMIT = 20
/** Hues new spaces cycle through: olive, blue, rose, teal, amber, violet, green, coral. */
export { SPACE_HUES }

/**
 * The trail model: Space → Trails → Nodes (a tree per trail).
 * Pure state, no Electron, so it can be unit tested.
 */
export class TrailEngine {
  spaces = new Map<string, Space>()
  pins = new Map<string, Pin>()
  sections = new Map<string, Section>()
  folders = new Map<string, Folder>()
  trails = new Map<string, Trail>()
  nodes = new Map<string, TrailNode>()
  currentTrailId: string | null = null
  activeSpaceId: string | null = null

  private undoStack: ClosedRecord[] = []
  /** Nodes inside a sign-in/payment flow → the page they started on. */
  private detours = new Map<string, Pick<TrailNode, 'url' | 'title' | 'favicon'>>()
  /** Secondary indexes to avoid O(N) full-table scans on snapshot() and tree queries. */
  private nodesByTrail = new Map<string, Set<TrailNode>>()
  private trailsBySpace = new Map<string, Set<Trail>>()
  private foldersBySpace = new Map<string, Set<Folder>>()
  private sectionsBySpace = new Map<string, Set<Section>>()
  private pinsBySpace = new Map<string, Set<Pin>>()
  private dirtySpaces = new Set<string>()
  private dirtyPins = new Set<string>()
  private dirtySections = new Set<string>()
  private dirtyFolders = new Set<string>()
  private dirtyTrails = new Set<string>()
  private dirtyNodes = new Set<string>()
  private deletedPins = new Set<string>()
  private deletedSections = new Set<string>()
  private deletedFolders = new Set<string>()
  private deletedTrails = new Set<string>()
  private deletedNodes = new Set<string>()
  private deletedSpaces = new Set<string>()

  constructor(
    data?: EngineData,
    private now: () => number = Date.now,
    private newId: () => string = randomUUID
  ) {
    for (const s of data?.spaces ?? []) this.spaces.set(s.id, s)
    for (const p of data?.pins ?? []) {
      if (this.spaces.has(p.spaceId)) {
        this.pins.set(p.id, p)
        this.indexAdd(this.pinsBySpace, p.spaceId, p)
      }
    }
    for (const sec of data?.sections ?? []) {
      this.sections.set(sec.id, sec)
      this.indexAdd(this.sectionsBySpace, sec.spaceId, sec)
    }
    for (const f of data?.folders ?? []) {
      const sec = f.sectionId ? this.sections.get(f.sectionId) : undefined
      const folder = { ...f, sectionId: sec && sec.spaceId === f.spaceId ? sec.id : null }
      this.folders.set(folder.id, folder)
      this.indexAdd(this.foldersBySpace, folder.spaceId, folder)
    }
    for (const t of data?.trails ?? []) {
      const folder = t.folderId ? this.folders.get(t.folderId) : undefined
      const validFolder = folder && folder.spaceId === t.spaceId ? folder.id : null
      const sec = !validFolder && t.sectionId ? this.sections.get(t.sectionId) : undefined
      const validSec = sec && sec.spaceId === t.spaceId ? sec.id : null
      const trail = { ...t, folderId: validFolder, sectionId: validSec }
      this.trails.set(trail.id, trail)
      this.indexAdd(this.trailsBySpace, trail.spaceId, trail)
    }
    for (const n of data?.nodes ?? []) {
      this.nodes.set(n.id, n)
      this.indexAdd(this.nodesByTrail, n.trailId, n)
    }
    this.currentTrailId = data?.currentTrailId ?? null
    if (this.currentTrailId && !this.trails.has(this.currentTrailId)) this.currentTrailId = null
    this.activeSpaceId = data?.activeSpaceId ?? this.currentTrail?.spaceId ?? null
    if (this.activeSpaceId && !this.spaces.has(this.activeSpaceId)) this.activeSpaceId = null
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

  get currentTrail(): Trail | null {
    return this.currentTrailId ? (this.trails.get(this.currentTrailId) ?? null) : null
  }

  get currentNode(): TrailNode | null {
    const id = this.currentTrail?.currentNodeId
    return id ? (this.nodes.get(id) ?? null) : null
  }

  node(id: string): TrailNode | undefined {
    return this.nodes.get(id)
  }

  children(nodeId: string | null, trailId: string): TrailNode[] {
    const set = this.nodesByTrail.get(trailId)
    if (!set || set.size === 0) return []
    const out: TrailNode[] = []
    for (const n of set) {
      if (n.parentId === nodeId) out.push(n)
    }
    out.sort((a, b) => a.createdAt - b.createdAt)
    return out
  }

  trailNodes(trailId: string): TrailNode[] {
    const set = this.nodesByTrail.get(trailId)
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

  trailsInFolder(folderId: string): Trail[] {
    const folder = this.folders.get(folderId)
    const set = folder ? this.trailsBySpace.get(folder.spaceId) : undefined
    if (!set || set.size === 0) return []
    const out: Trail[] = []
    for (const t of set) {
      if (t.folderId === folderId) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  directTrailsInSection(sectionId: string): Trail[] {
    const sec = this.sections.get(sectionId)
    const set = sec ? this.trailsBySpace.get(sec.spaceId) : undefined
    if (!set || set.size === 0) return []
    const out: Trail[] = []
    for (const t of set) {
      if (t.folderId === null && t.sectionId === sectionId) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  /** All trails inside a sidebar Space, including those nested inside its folders. */
  allTrailsInSection(sectionId: string): Trail[] {
    const sec = this.sections.get(sectionId)
    const set = sec ? this.trailsBySpace.get(sec.spaceId) : undefined
    if (!set || set.size === 0) return []
    const folderIds = new Set(this.foldersInSection(sectionId).map((f) => f.id))
    const out: Trail[] = []
    for (const t of set) {
      if (t.sectionId === sectionId || (t.folderId !== null && folderIds.has(t.folderId))) out.push(t)
    }
    return out
  }

  /** Which sidebar Space (section) a trail belongs to (directly or via its folder). */
  sectionOfTrail(trail: Trail): string | null {
    if (trail.folderId) return this.folders.get(trail.folderId)?.sectionId ?? null
    return trail.sectionId
  }

  rootTrailsInSpace(spaceId: string): Trail[] {
    const set = this.trailsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    const out: Trail[] = []
    for (const t of set) {
      if (t.folderId === null && t.sectionId === null) out.push(t)
    }
    out.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    return out
  }

  trailsInSpace(spaceId: string): Trail[] {
    const set = this.trailsBySpace.get(spaceId)
    if (!set || set.size === 0) return []
    return [...set].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  /** Sidebar Spaces, unsectioned folders, and unfiled trails in unified top-level display order. */
  topItems(
    spaceId: string
  ): ({ kind: 'section'; item: Section } | { kind: 'folder'; item: Folder } | { kind: 'trail'; item: Trail })[] {
    return [
      ...this.sectionsInSpace(spaceId).map((item) => ({ kind: 'section' as const, item })),
      ...this.rootFoldersInSpace(spaceId).map((item) => ({ kind: 'folder' as const, item })),
      ...this.rootTrailsInSpace(spaceId).map((item) => ({ kind: 'trail' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
  }

  /** Folders and direct trails inside a sidebar Space, in unified display order. */
  sectionItems(sectionId: string): ({ kind: 'folder'; item: Folder } | { kind: 'trail'; item: Trail })[] {
    return [
      ...this.foldersInSection(sectionId).map((item) => ({ kind: 'folder' as const, item })),
      ...this.directTrailsInSection(sectionId).map((item) => ({ kind: 'trail' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
  }

  /**
   * Everything a ⌘-number shortcut can jump to, top to bottom as the sidebar shows it:
   * pins first, then trails (walking into Spaces and folders). Empty trails are skipped.
   */
  tabOrder(spaceId: string): ({ kind: 'pin'; id: string } | { kind: 'trail'; id: string })[] {
    const out: ({ kind: 'pin'; id: string } | { kind: 'trail'; id: string })[] = this.pinsInSpace(spaceId).map(
      (p) => ({ kind: 'pin' as const, id: p.id })
    )
    const addTrail = (t: Trail): void => {
      if (this.trailNodes(t.id).length) out.push({ kind: 'trail', id: t.id })
    }
    const addFolder = (f: Folder): void => this.trailsInFolder(f.id).forEach(addTrail)
    for (const top of this.topItems(spaceId)) {
      if (top.kind === 'trail') addTrail(top.item)
      else if (top.kind === 'folder') addFolder(top.item)
      else
        for (const x of this.sectionItems(top.item.id)) {
          if (x.kind === 'trail') addTrail(x.item)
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
    for (const t of this.trailsBySpace.get(spaceId) ?? [])
      if (t.folderId === null && t.sectionId === null && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrder(spaceId: string, except?: string): number {
    let max = -Infinity
    for (const s of this.sectionsBySpace.get(spaceId) ?? []) if (s.id !== except && s.order > max) max = s.order
    for (const f of this.foldersBySpace.get(spaceId) ?? [])
      if (f.sectionId === null && f.id !== except && f.order > max) max = f.order
    for (const t of this.trailsBySpace.get(spaceId) ?? [])
      if (t.folderId === null && t.sectionId === null && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  private topOrderInSection(sectionId: string, except?: string): number {
    const sec = this.sections.get(sectionId)
    if (!sec) return 0
    let min = Infinity
    for (const f of this.foldersBySpace.get(sec.spaceId) ?? [])
      if (f.sectionId === sectionId && f.id !== except && f.order < min) min = f.order
    for (const t of this.trailsBySpace.get(sec.spaceId) ?? [])
      if (t.folderId === null && t.sectionId === sectionId && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrderInSection(sectionId: string, except?: string): number {
    const sec = this.sections.get(sectionId)
    if (!sec) return 0
    let max = -Infinity
    for (const f of this.foldersBySpace.get(sec.spaceId) ?? [])
      if (f.sectionId === sectionId && f.id !== except && f.order > max) max = f.order
    for (const t of this.trailsBySpace.get(sec.spaceId) ?? [])
      if (t.folderId === null && t.sectionId === sectionId && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  private topOrderInFolder(folderId: string, except?: string): number {
    const folder = this.folders.get(folderId)
    if (!folder) return 0
    let min = Infinity
    for (const t of this.trailsBySpace.get(folder.spaceId) ?? [])
      if (t.folderId === folderId && t.id !== except && t.order < min) min = t.order
    return min === Infinity ? 0 : min - 1
  }

  private bottomOrderInFolder(folderId: string, except?: string): number {
    const folder = this.folders.get(folderId)
    if (!folder) return 0
    let max = -Infinity
    for (const t of this.trailsBySpace.get(folder.spaceId) ?? [])
      if (t.folderId === folderId && t.id !== except && t.order > max) max = t.order
    return max === -Infinity ? 0 : max + 1
  }

  /** The trail immediately below `trailId` in its container, or null if it's last. */
  afterTrailId(trailId: string): string | null {
    const trail = this.trails.get(trailId)
    if (!trail) return null
    const list = trail.folderId
      ? this.trailsInFolder(trail.folderId)
      : trail.sectionId
        ? this.directTrailsInSection(trail.sectionId)
        : this.rootTrailsInSpace(trail.spaceId)
    const i = list.findIndex((t) => t.id === trailId)
    return i >= 0 ? (list[i + 1]?.id ?? null) : null
  }

  /** The slot immediately after `trail` in its container (folder, section, or top level). */
  afterTrailTarget(trailId: string): { folderId: string | null; sectionId: string | null; before: ItemRef | null } {
    const trail = this.trails.get(trailId)
    if (!trail) return { folderId: null, sectionId: null, before: null }
    if (trail.folderId) {
      const list = this.trailsInFolder(trail.folderId)
      const next = list[list.findIndex((t) => t.id === trailId) + 1]
      return { folderId: trail.folderId, sectionId: null, before: next ? { kind: 'trail', id: next.id } : null }
    }
    if (trail.sectionId) {
      const list = this.sectionItems(trail.sectionId)
      const next = list[list.findIndex((x) => x.kind === 'trail' && x.item.id === trailId) + 1]
      return {
        folderId: null,
        sectionId: trail.sectionId,
        before: next ? { kind: next.kind, id: next.item.id } : null
      }
    }
    const list = this.topItems(trail.spaceId)
    const next = list[list.findIndex((x) => x.kind === 'trail' && x.item.id === trailId) + 1]
    return { folderId: null, sectionId: null, before: next ? { kind: next.kind, id: next.item.id } : null }
  }

  private insertIndex<T>(list: T[], match: (item: T) => boolean, pos: PlacePos): number {
    const at = list.findIndex(match)
    if (at < 0) return list.length
    return pos === 'after' ? at + 1 : at
  }

  /**
   * Places a trail into `folderId`, `sectionId`, or profile top level, either
   * before/after `ref` or at the end when `ref` is null.
   */
  placeTrail(
    trailId: string,
    target: { folderId: string | null; sectionId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  ): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    const pos = target.pos ?? 'before'
    const ref = target.ref ?? null
    if (ref && ref.kind === 'trail' && ref.id === trailId) return

    let folderId = target.folderId ?? null
    let sectionId = folderId ? null : (target.sectionId ?? null)

    if (folderId !== null) {
      const folder = this.folders.get(folderId)
      if (!folder || folder.spaceId !== trail.spaceId) return
    } else if (sectionId !== null) {
      const sec = this.sections.get(sectionId)
      if (!sec || sec.spaceId !== trail.spaceId) return
    }

    if (trail.folderId !== folderId || trail.sectionId !== sectionId) {
      trail.folderId = folderId
      trail.sectionId = sectionId
      this.markTrail(trail)
    }

    if (folderId !== null) {
      const list = this.trailsInFolder(folderId).filter((t) => t.id !== trailId)
      const idx = ref?.kind === 'trail' ? this.insertIndex(list, (t) => t.id === ref.id, pos) : list.length
      list.splice(idx, 0, trail)
      list.forEach((t, i) => {
        if (t.order !== i) {
          t.order = i
          this.markTrail(t)
        }
      })
    } else if (sectionId !== null) {
      const list = this.sectionItems(sectionId).filter((x) => !(x.kind === 'trail' && x.item.id === trailId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'trail', item: trail })
      this.renumberItems(list)
    } else {
      const list = this.topItems(trail.spaceId).filter((x) => !(x.kind === 'trail' && x.item.id === trailId))
      const idx = ref ? this.insertIndex(list, (x) => x.kind === ref.kind && x.item.id === ref.id, pos) : list.length
      list.splice(idx, 0, { kind: 'trail', item: trail })
      this.renumberItems(list)
    }
  }

  /**
   * Moves a trail into `folderId` (or top level when null), placed right before
   * `before` (or last when null). Renumbers the destination container.
   */
  moveTrailToFolder(trailId: string, folderId: string | null, before: TopRef | null = null): void {
    this.placeTrail(trailId, { folderId, sectionId: null, ref: before, pos: 'before' })
  }

  /**
   * Drag and drop: puts a trail just before `beforeTrailId` (in that trail's
   * container), or last at top level when null.
   */
  reorderTrail(trailId: string, beforeTrailId: string | null): void {
    const target = beforeTrailId ? this.trails.get(beforeTrailId) : undefined
    this.placeTrail(trailId, {
      folderId: target?.folderId ?? null,
      sectionId: target?.folderId ? null : (target?.sectionId ?? null),
      ref: beforeTrailId ? { kind: 'trail', id: beforeTrailId } : null,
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
    list: ({ kind: 'section'; item: Section } | { kind: 'folder'; item: Folder } | { kind: 'trail'; item: Trail })[]
  ): void {
    list.forEach((x, i) => {
      if (x.item.order !== i) {
        x.item.order = i
        if (x.kind === 'section') this.markSection(x.item)
        else if (x.kind === 'folder') this.markFolder(x.item)
        else this.markTrail(x.item)
      }
    })
  }

  /** The trail you used most recently in a space, to land on after one goes. */
  recentTrail(spaceId: string): Trail | undefined {
    const set = this.trailsBySpace.get(spaceId)
    if (!set || set.size === 0) return undefined
    let best: Trail | undefined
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
    const trailSet = this.nodesByTrail.get(node.trailId)
    if (!trailSet || trailSet.size <= 1) return [nodeId]
    const byParent = new Map<string | null, TrailNode[]>()
    for (const n of trailSet) {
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

  // ── spaces & trails ────────────────────────────────────────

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
      currentTrailId: null,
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
   * Deletes a space and all its trails (not undoable; the UI confirms first).
   * The last space can't be deleted. Returns the removed node ids.
   */
  deleteSpace(spaceId: string): string[] {
    const ordered = this.orderedSpaces()
    if (ordered.length < 2 || !this.spaces.has(spaceId)) return []
    const removed: string[] = []
    const spaceTrails = this.trailsInSpace(spaceId)
    const goneTrails = new Set(spaceTrails.map((t) => t.id))
    for (const t of spaceTrails) {
      for (const n of this.trailNodes(t.id)) {
        this.detours.delete(n.id)
        this.deleteNode(n.id)
        removed.push(n.id)
      }
      this.trails.delete(t.id)
      this.indexDel(this.trailsBySpace, t.spaceId, t)
      this.dirtyTrails.delete(t.id)
      this.deletedTrails.add(t.id)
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
        !r.trails.some((t) => t.spaceId === spaceId) &&
        !goneTrails.has(r.prevTrailCurrent?.trailId ?? '')
    )
    for (const r of this.undoStack) if (r.prevTrailId && goneTrails.has(r.prevTrailId)) r.prevTrailId = null
    this.spaces.delete(spaceId)
    this.dirtySpaces.delete(spaceId)
    this.deletedSpaces.add(spaceId)
    if (this.activeSpaceId === spaceId) {
      const i = ordered.findIndex((s) => s.id === spaceId)
      this.switchSpace((ordered[i + 1] ?? ordered[i - 1]).id)
    }
    return removed
  }

  /** Shows another space, back on the trail you last had open there. */
  switchSpace(spaceId: string): void {
    const space = this.spaces.get(spaceId)
    if (!space) return
    this.activeSpaceId = spaceId
    const remembered = space.currentTrailId ? this.trails.get(space.currentTrailId) : undefined
    this.currentTrailId = remembered?.spaceId === spaceId ? remembered.id : (this.recentTrail(spaceId)?.id ?? null)
  }

  /** Moves a trail to another space. You stay where you are. */
  moveTrail(trailId: string, spaceId: string): void {
    const trail = this.trails.get(trailId)
    const target = this.spaces.get(spaceId)
    if (!trail || !target || trail.spaceId === spaceId) return
    const from = trail.spaceId
    trail.folderId = null
    trail.sectionId = null
    trail.order = this.topOrder(spaceId)
    this.indexDel(this.trailsBySpace, from, trail)
    trail.spaceId = spaceId
    this.indexAdd(this.trailsBySpace, spaceId, trail)
    this.markTrail(trail)
    target.currentTrailId = trailId
    this.dirtySpaces.add(spaceId)
    if (this.currentTrailId === trailId) {
      this.setCurrentTrail(this.recentTrail(from)?.id ?? null, from)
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
    const pin: Pin = {
      id: this.newId(),
      spaceId,
      pinnedUrl,
      url: pinnedUrl,
      title: opts?.title ?? '',
      customTitle: false,
      favicon: opts?.favicon ?? null,
      order: list.length ? list.at(-1)!.order + 1 : 0,
      createdAt: this.now()
    }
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

  /** Creates a Space right where `trailId` or `folderId` sits and moves it inside. */
  createSectionWith(initial: { trailId?: string; folderId?: string }, name = 'New space', icon = ''): Section | null {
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
    if (initial.trailId) {
      const trail = this.trails.get(initial.trailId)
      if (!trail) return null
      const top = this.topItems(trail.spaceId)
      const secId = this.sectionOfTrail(trail)
      const anchor: ItemRef = secId
        ? { kind: 'section', id: secId }
        : trail.folderId
          ? { kind: 'folder', id: trail.folderId }
          : { kind: 'trail', id: trail.id }
      const idx = top.findIndex((x) => x.kind === anchor.kind && x.item.id === anchor.id)
      const next = idx >= 0 ? top[idx + 1] : undefined
      const sec = this.createSection(trail.spaceId, name, icon)
      this.placeSection(sec.id, next ? { kind: next.kind, id: next.item.id } : null, 'before')
      this.placeTrail(trail.id, { folderId: null, sectionId: sec.id, ref: null })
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

  /** Moves a Space, its folders, and all its trails to another profile. */
  moveSection(sectionId: string, spaceId: string): void {
    const sec = this.sections.get(sectionId)
    const target = this.spaces.get(spaceId)
    if (!sec || !target || sec.spaceId === spaceId) return
    const from = sec.spaceId
    const folders = this.foldersInSection(sectionId)
    const trails = this.allTrailsInSection(sectionId)
    sec.order = this.topOrder(spaceId)
    this.indexDel(this.sectionsBySpace, from, sec)
    sec.spaceId = spaceId
    this.indexAdd(this.sectionsBySpace, spaceId, sec)
    this.markSection(sec)
    for (const f of folders) {
      this.indexDel(this.foldersBySpace, from, f)
      f.spaceId = spaceId
      this.indexAdd(this.foldersBySpace, spaceId, f)
      this.markFolder(f)
    }
    let movedCurrent = false
    for (const t of trails) {
      this.indexDel(this.trailsBySpace, from, t)
      t.spaceId = spaceId
      this.indexAdd(this.trailsBySpace, spaceId, t)
      this.markTrail(t)
      if (this.currentTrailId === t.id) movedCurrent = true
    }
    if (trails.length) {
      target.currentTrailId = trails[0].id
      this.dirtySpaces.add(spaceId)
    }
    if (movedCurrent) {
      this.setCurrentTrail(this.recentTrail(from)?.id ?? null, from)
    }
  }

  /** Deletes the Space and moves its folders & trails out to the profile's top level right where it stood. */
  ungroupSection(sectionId: string): void {
    const sec = this.sections.get(sectionId)
    if (!sec) return
    const children = this.sectionItems(sectionId)
    const top = this.topItems(sec.spaceId)
    const idx = top.findIndex((x) => x.kind === 'section' && x.item.id === sectionId)
    for (const child of children) {
      child.item.sectionId = null
      if (child.kind === 'folder') this.markFolder(child.item)
      else this.markTrail(child.item)
    }
    const nextTop = [...top]
    if (idx >= 0) nextTop.splice(idx, 1, ...children)
    else nextTop.push(...children)
    this.sections.delete(sectionId)
    this.indexDel(this.sectionsBySpace, sec.spaceId, sec)
    this.dirtySections.delete(sectionId)
    this.deletedSections.add(sectionId)
    this.renumberItems(nextTop)
  }

  /** Closes a Space and all folders/trails inside it (undoable in one step if it had pages). Returns removed node ids. */
  closeSection(sectionId: string): string[] {
    const sec = this.sections.get(sectionId)
    if (!sec) return []
    const folders = this.foldersInSection(sectionId)
    const trails = this.allTrailsInSection(sectionId)
    const record: ClosedRecord = {
      label: sec.name || 'Space',
      section: { ...sec },
      folders: folders.map((f) => ({ ...f })),
      trails: [],
      nodes: [],
      reparented: [],
      prevTrailId: this.currentTrailId,
      prevNodeId: this.currentNode?.id ?? null,
      prevTrailCurrent: null
    }
    const removedNodes: string[] = []
    let closedCurrent = false
    for (const t of trails) {
      record.trails.push({ ...t })
      for (const n of this.trailNodes(t.id)) {
        this.revertDetour(n.id)
        record.nodes.push(n)
        this.deleteNode(n.id)
        removedNodes.push(n.id)
      }
      this.trails.delete(t.id)
      this.indexDel(this.trailsBySpace, t.spaceId, t)
      this.deletedTrails.add(t.id)
      this.dirtyTrails.delete(t.id)
      if (this.currentTrailId === t.id) closedCurrent = true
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
      this.setCurrentTrail(this.recentTrail(sec.spaceId)?.id ?? null, sec.spaceId)
    }
    if (record.nodes.length) this.pushRecord(record)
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

  /** Creates a folder right where `trailId` sits and moves the trail into it. */
  createFolderWithTrail(trailId: string, name = 'New folder'): Folder | null {
    const trail = this.trails.get(trailId)
    if (!trail) return null
    const spaceId = trail.spaceId
    const secId = this.sectionOfTrail(trail)
    const siblings = secId ? this.sectionItems(secId) : this.topItems(spaceId)
    const anchor: ItemRef = trail.folderId
      ? { kind: 'folder', id: trail.folderId }
      : { kind: 'trail', id: trailId }
    const idx = siblings.findIndex((x) => x.kind === anchor.kind && x.item.id === anchor.id)
    const next = idx >= 0 ? siblings[idx + 1] : undefined
    const folder = this.createFolder(spaceId, name, secId)
    this.placeFolder(folder.id, {
      sectionId: secId,
      ref: next ? { kind: next.kind, id: next.item.id } : null,
      pos: 'before'
    })
    this.moveTrailToFolder(trailId, folder.id, null)
    return folder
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

  /** Moves a folder and all its trails to another space. You stay where you are. */
  moveFolder(folderId: string, spaceId: string): void {
    const folder = this.folders.get(folderId)
    const target = this.spaces.get(spaceId)
    if (!folder || !target || folder.spaceId === spaceId) return
    const from = folder.spaceId
    const trails = this.trailsInFolder(folderId)
    folder.sectionId = null
    folder.order = this.topOrder(spaceId)
    this.indexDel(this.foldersBySpace, from, folder)
    folder.spaceId = spaceId
    this.indexAdd(this.foldersBySpace, spaceId, folder)
    this.markFolder(folder)
    let movedCurrent = false
    for (const t of trails) {
      this.indexDel(this.trailsBySpace, from, t)
      t.spaceId = spaceId
      this.indexAdd(this.trailsBySpace, spaceId, t)
      this.markTrail(t)
      if (this.currentTrailId === t.id) movedCurrent = true
    }
    if (trails.length) {
      target.currentTrailId = trails[0].id
      this.dirtySpaces.add(spaceId)
    }
    if (movedCurrent) {
      this.setCurrentTrail(this.recentTrail(from)?.id ?? null, from)
    }
  }

  /** Deletes the folder and moves its trails out right where it stood (in its Space or top level). */
  ungroupFolder(folderId: string): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    const trails = this.trailsInFolder(folderId)
    const secId = folder.sectionId
    const siblings = secId ? this.sectionItems(secId) : this.topItems(folder.spaceId)
    const idx = siblings.findIndex((x) => x.kind === 'folder' && x.item.id === folderId)
    for (const t of trails) {
      t.folderId = null
      t.sectionId = secId
      this.markTrail(t)
    }
    const nextList = [...siblings]
    if (idx >= 0) nextList.splice(idx, 1, ...trails.map((item) => ({ kind: 'trail' as const, item })))
    else nextList.push(...trails.map((item) => ({ kind: 'trail' as const, item })))
    this.folders.delete(folderId)
    this.indexDel(this.foldersBySpace, folder.spaceId, folder)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    this.renumberItems(nextList)
  }

  /** Closes a folder and all trails inside it (undoable if it contained any pages). Returns removed node ids. */
  closeFolder(folderId: string): string[] {
    const folder = this.folders.get(folderId)
    if (!folder) return []
    const trails = this.trailsInFolder(folderId)
    const record: ClosedRecord = {
      label: folder.name || 'Folder',
      section: null,
      folders: [{ ...folder }],
      trails: [],
      nodes: [],
      reparented: [],
      prevTrailId: this.currentTrailId,
      prevNodeId: this.currentNode?.id ?? null,
      prevTrailCurrent: null
    }
    const removedNodes: string[] = []
    let closedCurrent = false
    for (const t of trails) {
      record.trails.push({ ...t })
      for (const n of this.trailNodes(t.id)) {
        this.revertDetour(n.id)
        record.nodes.push(n)
        this.deleteNode(n.id)
        removedNodes.push(n.id)
      }
      this.trails.delete(t.id)
      this.indexDel(this.trailsBySpace, t.spaceId, t)
      this.deletedTrails.add(t.id)
      this.dirtyTrails.delete(t.id)
      if (this.currentTrailId === t.id) closedCurrent = true
    }
    this.folders.delete(folderId)
    this.indexDel(this.foldersBySpace, folder.spaceId, folder)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    if (closedCurrent) {
      this.setCurrentTrail(this.recentTrail(folder.spaceId)?.id ?? null, folder.spaceId)
    }
    if (record.nodes.length) this.pushRecord(record)
    return removedNodes
  }

  createTrail(
    spaceId: string,
    folderId: string | null = null,
    opts?: { position?: 'top' | 'bottom'; sectionId?: string | null }
  ): Trail {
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
    const trail = this.makeTrail(spaceId, validFolder, opts?.position ?? 'top', validSec)
    this.setCurrentTrail(trail.id)
    return trail
  }

  private makeTrail(
    spaceId: string,
    folderId: string | null = null,
    position: 'top' | 'bottom' = 'top',
    sectionId: string | null = null
  ): Trail {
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
    const trail: Trail = {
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
    this.trails.set(trail.id, trail)
    this.indexAdd(this.trailsBySpace, trail.spaceId, trail)
    this.markTrail(trail)
    return trail
  }

  renameTrail(trailId: string, title: string): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    const clean = title.trim()
    if (clean) {
      trail.title = clean
      trail.customTitle = true
    } else {
      // Clearing the name hands it back to auto-titling.
      trail.customTitle = false
      const root = this.children(null, trailId)[0]
      trail.title = root?.title ?? ''
    }
    this.markTrail(trail)
  }

  toggleTrail(trailId: string): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    trail.collapsed = !trail.collapsed
    this.markTrail(trail)
  }

  // ── nodes ──────────────────────────────────────────────────

  /** Adds a page to a trail. `focus` makes it the current page. */
  addNode(trailId: string, parentId: string | null, url: string, opts: { focus: boolean }): TrailNode {
    const t = this.now()
    const node: TrailNode = {
      id: this.newId(),
      trailId,
      parentId,
      url,
      title: '',
      favicon: null,
      scrollY: 0,
      createdAt: t,
      lastVisitedAt: opts.focus ? t : 0
    }
    this.nodes.set(node.id, node)
    this.indexAdd(this.nodesByTrail, node.trailId, node)
    this.dirtyNodes.add(node.id)
    if (opts.focus) this.select(node.id)
    return node
  }

  /**
   * Duplicates a page: a top page becomes a new trail right below this one;
   * a nested page becomes a sibling under the same parent. Focuses the copy.
   */
  duplicateNode(nodeId: string): TrailNode | null {
    const node = this.nodes.get(nodeId)
    const trail = node && this.trails.get(node.trailId)
    if (!node || !trail) return null
    let targetTrailId = trail.id
    if (node.parentId === null) {
      const slot = this.afterTrailTarget(trail.id)
      const copyTrail = this.createTrail(trail.spaceId, slot.folderId, { sectionId: slot.sectionId })
      this.placeTrail(copyTrail.id, {
        folderId: slot.folderId,
        sectionId: slot.sectionId,
        ref: slot.before,
        pos: 'before'
      })
      targetTrailId = copyTrail.id
    }
    const copy = this.addNode(targetTrailId, node.parentId, node.url, { focus: true })
    if (node.title || node.favicon) {
      this.updateNode(copy.id, { title: node.title, favicon: node.favicon })
    }
    return copy
  }

  select(nodeId: string): TrailNode | null {
    const node = this.nodes.get(nodeId)
    const trail = node && this.trails.get(node.trailId)
    if (!node || !trail) return null
    const t = this.now()
    node.lastVisitedAt = t
    trail.currentNodeId = node.id
    trail.lastUsedAt = t
    if (trail.folderId) this.setFolderCollapsed(trail.folderId, false)
    const secId = this.sectionOfTrail(trail)
    if (secId) this.setSectionCollapsed(secId, false)
    this.setCurrentTrail(trail.id)
    this.dirtyNodes.add(node.id)
    this.markTrail(trail)
    return node
  }

  selectTrail(trailId: string): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    this.setCurrentTrail(trailId)
  }

  updateNode(nodeId: string, patch: Partial<Pick<TrailNode, 'url' | 'title' | 'favicon' | 'scrollY'>>): void {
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
      const trail = this.trails.get(node.trailId)
      if (trail && !trail.customTitle) {
        const root = this.children(null, trail.id)[0]
        if (root?.id === node.id) {
          trail.title = node.title
          this.markTrail(trail)
        }
      }
    }
  }

  /** Back = up to the parent. Never deletes anything. */
  backTarget(): TrailNode | null {
    const cur = this.currentNode
    return cur?.parentId ? (this.nodes.get(cur.parentId) ?? null) : null
  }

  /** Forward = down to the child you visited most recently. */
  forwardTarget(): TrailNode | null {
    const cur = this.currentNode
    if (!cur) return null
    const kids = this.children(cur.id, cur.trailId)
    if (!kids.length) return null
    return kids.reduce((a, b) => (b.lastVisitedAt > a.lastVisitedAt ? b : a))
  }

  /** Same-trail child of `parentId` already at this url, if any. */
  findChildByUrl(parentId: string, url: string): TrailNode | null {
    const parent = this.nodes.get(parentId)
    if (!parent) return null
    return this.children(parentId, parent.trailId).find((c) => c.url === url) ?? null
  }

  // ── detours (sign-in / payment flows) ──────────────────────

  inDetour(nodeId: string): boolean {
    return this.detours.has(nodeId)
  }

  get detourNodeIds(): string[] {
    return [...this.detours.keys()]
  }

  /** Remember where the node was before the flow started. */
  startDetour(nodeId: string): void {
    const n = this.nodes.get(nodeId)
    if (!n || this.detours.has(nodeId)) return
    this.detours.set(nodeId, { url: n.url, title: n.title, favicon: n.favicon })
  }

  /** The flow finished: the node keeps the page it landed on. */
  endDetour(nodeId: string): void {
    this.detours.delete(nodeId)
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
   * Drag and drop: moves a page and its branch under `parentId`, in any trail
   * of the same space. `null` makes it the top page of a new trail, placed
   * before `beforeTrailId` (or last). A trail
   * left with no pages goes. The page on screen stays on screen. Returns
   * false when the move is impossible or changes nothing.
   */
  moveNode(
    nodeId: string,
    parentId: string | null,
    beforeTrailId: string | null = null,
    opts?: {
      folderId?: string | null
      sectionId?: string | null
      beforeFolderId?: string | null
      ref?: ItemRef | null
      pos?: PlacePos
    }
  ): boolean {
    const node = this.nodes.get(nodeId)
    const source = node && this.trails.get(node.trailId)
    if (!node || !source || parentId === node.parentId) return false
    const branch = this.subtree(nodeId)
    if (parentId && (branch.includes(parentId) || !this.nodes.has(parentId))) return false
    if (!parentId && this.trailNodes(source.id).length === branch.length) return false

    const target = parentId ? this.trails.get(this.nodes.get(parentId)!.trailId)! : this.makeTrail(source.spaceId)
    if (!parentId) {
      if (opts?.ref !== undefined || opts?.sectionId !== undefined) {
        this.placeTrail(target.id, {
          folderId: opts.folderId ?? null,
          sectionId: opts.sectionId ?? null,
          ref: opts.ref ?? (beforeTrailId ? { kind: 'trail', id: beforeTrailId } : null),
          pos: opts.pos ?? 'before'
        })
      } else if (opts?.beforeFolderId) {
        this.moveTrailToFolder(target.id, null, { kind: 'folder', id: opts.beforeFolderId })
      } else if (opts?.folderId !== undefined) {
        this.moveTrailToFolder(
          target.id,
          opts.folderId,
          beforeTrailId ? { kind: 'trail', id: beforeTrailId } : null
        )
      } else {
        this.reorderTrail(target.id, beforeTrailId)
      }
    }
    const onScreen = this.currentTrailId === source.id && branch.includes(source.currentNodeId ?? '')
    const movedCurrent = branch.includes(source.currentNodeId ?? '') ? source.currentNodeId : null

    const oldParent = node.parentId
    for (const id of branch) {
      const moved = this.nodes.get(id)!
      if (moved.trailId !== target.id) {
        this.indexDel(this.nodesByTrail, moved.trailId, moved)
        moved.trailId = target.id
        this.indexAdd(this.nodesByTrail, target.id, moved)
      }
      this.dirtyNodes.add(id)
    }
    node.parentId = parentId

    if (target !== source) {
      // The source trail falls back to where the page hung from.
      if (movedCurrent) source.currentNodeId = oldParent ?? this.trailNodes(source.id).at(-1)?.id ?? null
      if (movedCurrent && (onScreen || !target.currentNodeId)) target.currentNodeId = movedCurrent
      if (!target.currentNodeId) target.currentNodeId = nodeId
      this.markTrail(source)
      this.markTrail(target)
    }

    for (const t of [source, target]) {
      if (!t.customTitle) t.title = this.children(null, t.id)[0]?.title || t.title
    }

    if (!this.trailNodes(source.id).length) {
      this.trails.delete(source.id)
      this.indexDel(this.trailsBySpace, source.spaceId, source)
      this.dirtyTrails.delete(source.id)
      this.deletedTrails.add(source.id)
      if (this.currentTrailId === source.id && !onScreen) {
        this.setCurrentTrail(this.recentTrail(source.spaceId)?.id ?? null, source.spaceId)
      }
    }
    if (onScreen) this.setCurrentTrail(target.id)
    return true
  }

  // ── closing & undo ─────────────────────────────────────────

  /**
   * Closes a node. `'page'` removes only the node: its oldest child takes its
   * place and the other children move under that heir, so closing a trail's
   * top page keeps the trail. `'branch'` removes the node and its subtree.
   */
  closeNode(nodeId: string, mode: CloseMode): void {
    const node = this.nodes.get(nodeId)
    const trail = node && this.trails.get(node.trailId)
    if (!node || !trail) return

    const removed = mode === 'page' ? [nodeId] : this.subtree(nodeId)
    removed.forEach((id) => this.revertDetour(id))
    const record = this.beginRecord(node.title || node.url, trail)

    let heir: TrailNode | undefined
    if (mode === 'page') {
      const [first, ...rest] = this.children(nodeId, trail.id)
      heir = first
      const moves: [TrailNode, string | null][] = first
        ? [[first, node.parentId], ...rest.map((c): [TrailNode, string | null] => [c, first.id])]
        : []
      for (const [c, parentId] of moves) {
        record.reparented.push({ id: c.id, parentId: c.parentId })
        c.parentId = parentId
        this.dirtyNodes.add(c.id)
      }
    }

    if (trail.currentNodeId && removed.includes(trail.currentNodeId)) {
      trail.currentNodeId =
        node.parentId ??
        heir?.id ??
        this.children(null, trail.id).find((r) => r.id !== nodeId)?.id ??
        null
      this.markTrail(trail)
    }

    for (const id of removed) {
      record.nodes.push(this.nodes.get(id)!)
      this.deleteNode(id)
    }

    // The top page may have changed: re-title from the new first root.
    if (!trail.customTitle) {
      trail.title = this.children(null, trail.id)[0]?.title ?? trail.title
      this.markTrail(trail)
    }
    this.pushRecord(record)
  }

  closeTrail(trailId: string): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    const nodes = this.trailNodes(trailId)
    for (const n of nodes) this.revertDetour(n.id)
    const record = this.beginRecord(trail.title || 'Trail', trail)
    record.trails.push({ ...trail })
    for (const n of nodes) {
      record.nodes.push(n)
      this.deleteNode(n.id)
    }
    this.trails.delete(trailId)
    this.indexDel(this.trailsBySpace, trail.spaceId, trail)
    this.deletedTrails.add(trailId)
    this.dirtyTrails.delete(trailId)
    if (this.currentTrailId === trailId) {
      this.setCurrentTrail(this.recentTrail(trail.spaceId)?.id ?? null, trail.spaceId)
    }
    // A trail that never opened a page has nothing worth bringing back.
    if (record.nodes.length) this.pushRecord(record)
  }

  get canUndoClose(): boolean {
    return this.undoStack.length > 0
  }

  /** Reverses the most recent close. Returns the restored current node id. */
  undoClose(): string | null {
    const r = this.undoStack.pop()
    if (!r) return null
    if (r.section) {
      this.sections.set(r.section.id, r.section)
      this.indexAdd(this.sectionsBySpace, r.section.spaceId, r.section)
      this.deletedSections.delete(r.section.id)
      this.markSection(r.section)
    }
    for (const f of r.folders) {
      if (f.sectionId && !this.sections.has(f.sectionId)) f.sectionId = null
      this.folders.set(f.id, f)
      this.indexAdd(this.foldersBySpace, f.spaceId, f)
      this.deletedFolders.delete(f.id)
      this.markFolder(f)
    }
    for (const t of r.trails) {
      if (t.folderId && !this.folders.has(t.folderId)) t.folderId = null
      if (t.sectionId && !this.sections.has(t.sectionId)) t.sectionId = null
      this.trails.set(t.id, t)
      this.indexAdd(this.trailsBySpace, t.spaceId, t)
      this.deletedTrails.delete(t.id)
      this.markTrail(t)
    }
    for (const n of r.nodes) {
      this.nodes.set(n.id, n)
      this.indexAdd(this.nodesByTrail, n.trailId, n)
      this.deletedNodes.delete(n.id)
      this.dirtyNodes.add(n.id)
    }
    for (const { id, parentId } of r.reparented) {
      const n = this.nodes.get(id)
      if (n) {
        n.parentId = parentId
        this.dirtyNodes.add(id)
      }
    }
    if (r.prevTrailCurrent) {
      const t = this.trails.get(r.prevTrailCurrent.trailId)
      if (t) {
        t.currentNodeId = r.prevTrailCurrent.nodeId
        if (!t.customTitle) t.title = this.children(null, t.id)[0]?.title ?? t.title
        this.markTrail(t)
      }
    }
    this.setCurrentTrail(r.prevTrailId)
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
      this.dirtyTrails.size > 0 ||
      this.deletedTrails.size > 0 ||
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
      trails: [...this.dirtyTrails].map((id) => this.trails.get(id)!).filter(Boolean),
      nodes: [...this.dirtyNodes].map((id) => this.nodes.get(id)!).filter(Boolean),
      deletedTrailIds: [...this.deletedTrails],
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
    this.dirtyTrails.clear()
    this.dirtyNodes.clear()
    this.deletedTrails.clear()
    this.deletedNodes.clear()
    return c
  }

  /**
   * Applies entity upserts and deletes received from remote sync without marking them dirty.
   * Preserves all tree, container, and active-pointer invariants after merging.
   */
  applyRemoteChanges(incoming: Changes): RemoteApplyResult {
    const applied: Changes = {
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
    const removedNodeIds = new Set<string>()
    const removedPinIds = new Set<string>()
    const prevSpaceId = this.activeSpaceId
    const prevTrailId = this.currentTrailId
    const prevNodeId = this.currentNode?.id ?? null
    let changed = false

    // If this device only has a pristine, empty default space and remote brings spaces,
    // drop the local placeholder so first sign-in doesn't leave a duplicate "Profile 1".
    const isPristineLocal =
      this.spaces.size === 1 &&
      this.pins.size === 0 &&
      this.sections.size === 0 &&
      this.folders.size === 0 &&
      this.nodes.size === 0 &&
      this.trails.size <= 1
    if (isPristineLocal && incoming.spaces.length > 0) {
      const onlySpace = [...this.spaces.values()][0]
      if (!incoming.spaces.some((s) => s.id === onlySpace.id)) {
        for (const t of [...this.trails.values()]) {
          this.indexDel(this.trailsBySpace, t.spaceId, t)
          this.trails.delete(t.id)
          applied.deletedTrailIds.push(t.id)
        }
        this.spaces.delete(onlySpace.id)
        applied.deletedSpaceIds.push(onlySpace.id)
        if (this.activeSpaceId === onlySpace.id) this.activeSpaceId = null
        this.currentTrailId = null
        changed = true
      }
    }

    // 1. Apply upserts
    for (const s of incoming.spaces) {
      this.spaces.set(s.id, { ...s })
      applied.spaces.push(this.spaces.get(s.id)!)
      changed = true
    }
    for (const p of incoming.pins) {
      const prev = this.pins.get(p.id)
      if (prev) this.indexDel(this.pinsBySpace, prev.spaceId, prev)
      const next = { ...p }
      this.pins.set(next.id, next)
      this.indexAdd(this.pinsBySpace, next.spaceId, next)
      applied.pins.push(next)
      changed = true
    }
    for (const sec of incoming.sections) {
      const prev = this.sections.get(sec.id)
      if (prev) this.indexDel(this.sectionsBySpace, prev.spaceId, prev)
      const next = { ...sec }
      this.sections.set(next.id, next)
      this.indexAdd(this.sectionsBySpace, next.spaceId, next)
      applied.sections.push(next)
      changed = true
    }
    for (const f of incoming.folders) {
      const prev = this.folders.get(f.id)
      if (prev) this.indexDel(this.foldersBySpace, prev.spaceId, prev)
      const next = { ...f }
      this.folders.set(next.id, next)
      this.indexAdd(this.foldersBySpace, next.spaceId, next)
      applied.folders.push(next)
      changed = true
    }
    for (const t of incoming.trails) {
      const prev = this.trails.get(t.id)
      if (prev) this.indexDel(this.trailsBySpace, prev.spaceId, prev)
      const next = { ...t }
      this.trails.set(next.id, next)
      this.indexAdd(this.trailsBySpace, next.spaceId, next)
      applied.trails.push(next)
      changed = true
    }
    for (const n of incoming.nodes) {
      const prev = this.nodes.get(n.id)
      if (prev) this.indexDel(this.nodesByTrail, prev.trailId, prev)
      const next = { ...n }
      this.nodes.set(next.id, next)
      this.indexAdd(this.nodesByTrail, next.trailId, next)
      applied.nodes.push(next)
      changed = true
    }

    // 2. Apply deletes
    for (const id of incoming.deletedNodeIds) {
      const existing = this.nodes.get(id)
      if (existing) {
        this.indexDel(this.nodesByTrail, existing.trailId, existing)
        this.nodes.delete(id)
        removedNodeIds.add(id)
        changed = true
      }
      applied.deletedNodeIds.push(id)
    }
    for (const id of incoming.deletedTrailIds) {
      const existing = this.trails.get(id)
      if (existing) {
        this.indexDel(this.trailsBySpace, existing.spaceId, existing)
        this.trails.delete(id)
        changed = true
      }
      applied.deletedTrailIds.push(id)
    }
    for (const id of incoming.deletedFolderIds) {
      const existing = this.folders.get(id)
      if (existing) {
        this.indexDel(this.foldersBySpace, existing.spaceId, existing)
        this.folders.delete(id)
        changed = true
      }
      applied.deletedFolderIds.push(id)
    }
    for (const id of incoming.deletedSectionIds) {
      const existing = this.sections.get(id)
      if (existing) {
        this.indexDel(this.sectionsBySpace, existing.spaceId, existing)
        this.sections.delete(id)
        changed = true
      }
      applied.deletedSectionIds.push(id)
    }
    for (const id of incoming.deletedPinIds) {
      const existing = this.pins.get(id)
      if (existing) {
        this.indexDel(this.pinsBySpace, existing.spaceId, existing)
        this.pins.delete(id)
        removedPinIds.add(id)
        changed = true
      }
      applied.deletedPinIds.push(id)
    }
    for (const id of incoming.deletedSpaceIds) {
      if (this.spaces.delete(id)) changed = true
      applied.deletedSpaceIds.push(id)
    }

    if (!changed) {
      return { changed: false, applied, removedNodeIds: [], removedPinIds: [], activeChanged: false }
    }

    // 3. Repair referential and tree invariants
    for (const p of [...this.pins.values()]) {
      if (!this.spaces.has(p.spaceId)) {
        this.indexDel(this.pinsBySpace, p.spaceId, p)
        this.pins.delete(p.id)
        removedPinIds.add(p.id)
        applied.deletedPinIds.push(p.id)
      }
    }
    for (const sec of [...this.sections.values()]) {
      if (!this.spaces.has(sec.spaceId)) {
        this.indexDel(this.sectionsBySpace, sec.spaceId, sec)
        this.sections.delete(sec.id)
        applied.deletedSectionIds.push(sec.id)
      }
    }
    for (const f of [...this.folders.values()]) {
      if (!this.spaces.has(f.spaceId)) {
        this.indexDel(this.foldersBySpace, f.spaceId, f)
        this.folders.delete(f.id)
        applied.deletedFolderIds.push(f.id)
        continue
      }
      if (f.sectionId) {
        const sec = this.sections.get(f.sectionId)
        if (!sec || sec.spaceId !== f.spaceId) {
          f.sectionId = null
          applied.folders.push(f)
        }
      }
    }
    for (const t of [...this.trails.values()]) {
      if (!this.spaces.has(t.spaceId)) {
        this.indexDel(this.trailsBySpace, t.spaceId, t)
        this.trails.delete(t.id)
        applied.deletedTrailIds.push(t.id)
        continue
      }
      let repaired = false
      if (t.folderId) {
        const f = this.folders.get(t.folderId)
        if (!f || f.spaceId !== t.spaceId) {
          t.folderId = null
          repaired = true
        } else if (t.sectionId !== null) {
          t.sectionId = null
          repaired = true
        }
      }
      if (!t.folderId && t.sectionId) {
        const sec = this.sections.get(t.sectionId)
        if (!sec || sec.spaceId !== t.spaceId) {
          t.sectionId = null
          repaired = true
        }
      }
      if (repaired) applied.trails.push(t)
    }
    for (const n of [...this.nodes.values()]) {
      if (!this.trails.has(n.trailId)) {
        this.indexDel(this.nodesByTrail, n.trailId, n)
        this.nodes.delete(n.id)
        removedNodeIds.add(n.id)
        applied.deletedNodeIds.push(n.id)
        continue
      }
      if (n.parentId) {
        const parent = this.nodes.get(n.parentId)
        if (!parent || parent.trailId !== n.trailId || parent.id === n.id) {
          n.parentId = null
          applied.nodes.push(n)
        }
      }
    }
    // Break any cycle formed by concurrent reparenting on two machines.
    for (const n of this.nodes.values()) {
      const seen = new Set<string>([n.id])
      let cur = n.parentId
      while (cur) {
        if (seen.has(cur)) {
          n.parentId = null
          applied.nodes.push(n)
          break
        }
        seen.add(cur)
        cur = this.nodes.get(cur)?.parentId ?? null
      }
    }
    for (const t of this.trails.values()) {
      if (t.currentNodeId) {
        const cur = this.nodes.get(t.currentNodeId)
        if (!cur || cur.trailId !== t.id) {
          t.currentNodeId = this.trailNodes(t.id)[0]?.id ?? null
          applied.trails.push(t)
        }
      }
    }

    // Ensure at least one space exists and active pointers remain valid.
    if (this.spaces.size === 0) {
      const fallback = this.ensureSpace()
      this.dirtySpaces.delete(fallback.id)
      applied.spaces.push(fallback)
    }
    if (!this.activeSpaceId || !this.spaces.has(this.activeSpaceId)) {
      this.activeSpaceId = this.orderedSpaces()[0]?.id ?? null
    }
    if (this.currentTrailId) {
      const curTrail = this.trails.get(this.currentTrailId)
      if (!curTrail || curTrail.spaceId !== this.activeSpaceId) {
        this.currentTrailId = null
      }
    }
    if (!this.currentTrailId && this.activeSpaceId) {
      const sp = this.spaces.get(this.activeSpaceId)
      const candidate =
        sp?.currentTrailId && this.trails.get(sp.currentTrailId)?.spaceId === this.activeSpaceId
          ? sp.currentTrailId
          : (this.trailsInSpace(this.activeSpaceId)[0]?.id ?? null)
      this.currentTrailId = candidate
    }

    const activeChanged =
      this.activeSpaceId !== prevSpaceId ||
      this.currentTrailId !== prevTrailId ||
      (this.currentNode?.id ?? null) !== prevNodeId

    return {
      changed: true,
      applied,
      removedNodeIds: [...removedNodeIds],
      removedPinIds: [...removedPinIds],
      activeChanged
    }
  }

  // ── internals ──────────────────────────────────────────────

  private beginRecord(label: string, trail: Trail): ClosedRecord {
    return {
      label,
      section: null,
      folders: [],
      trails: [],
      nodes: [],
      reparented: [],
      prevTrailId: this.currentTrailId,
      prevNodeId: this.currentNode?.id ?? null,
      prevTrailCurrent: { trailId: trail.id, nodeId: trail.currentNodeId }
    }
  }

  private pushRecord(r: ClosedRecord): void {
    this.undoStack.push(r)
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift()
  }

  private deleteNode(id: string): void {
    const existing = this.nodes.get(id)
    if (existing) this.indexDel(this.nodesByTrail, existing.trailId, existing)
    this.nodes.delete(id)
    this.dirtyNodes.delete(id)
    this.deletedNodes.add(id)
  }

  /**
   * The one place the current trail changes. Keeps the active space and
   * each space's "last trail" in sync. `spaceId` is needed when id is null.
   */
  private setCurrentTrail(id: string | null, spaceId?: string): void {
    this.currentTrailId = id
    const sid = (id ? this.trails.get(id)?.spaceId : spaceId) ?? null
    if (!sid) return
    this.activeSpaceId = sid
    const space = this.spaces.get(sid)
    if (space && space.currentTrailId !== id) {
      space.currentTrailId = id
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

  private markTrail(t: Trail): void {
    this.dirtyTrails.add(t.id)
  }
}
