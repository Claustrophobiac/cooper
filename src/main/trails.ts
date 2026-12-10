import { randomUUID } from 'node:crypto'
import { SPACE_HUES, type CloseMode, type Folder, type Space, type Trail, type TrailNode } from '../shared/types'

export type TopRef = { kind: 'folder' | 'trail'; id: string }

/** Everything a close removed or moved, so it can be put back. */
interface ClosedRecord {
  label: string
  folder: Folder | null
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
  folders: Folder[]
  deletedFolderIds: string[]
  trails: Trail[]
  nodes: TrailNode[]
  deletedTrailIds: string[]
  deletedNodeIds: string[]
}

export interface EngineData {
  spaces: Space[]
  folders?: Folder[]
  trails: Trail[]
  nodes: TrailNode[]
  currentTrailId?: string | null
  activeSpaceId?: string | null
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
  folders = new Map<string, Folder>()
  trails = new Map<string, Trail>()
  nodes = new Map<string, TrailNode>()
  currentTrailId: string | null = null
  activeSpaceId: string | null = null

  private undoStack: ClosedRecord[] = []
  /** Nodes inside a sign-in/payment flow → the page they started on. */
  private detours = new Map<string, Pick<TrailNode, 'url' | 'title' | 'favicon'>>()
  private dirtySpaces = new Set<string>()
  private dirtyFolders = new Set<string>()
  private dirtyTrails = new Set<string>()
  private dirtyNodes = new Set<string>()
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
    for (const f of data?.folders ?? []) this.folders.set(f.id, f)
    for (const t of data?.trails ?? []) {
      const folder = t.folderId ? this.folders.get(t.folderId) : undefined
      this.trails.set(t.id, { ...t, folderId: folder && folder.spaceId === t.spaceId ? folder.id : null })
    }
    for (const n of data?.nodes ?? []) this.nodes.set(n.id, n)
    this.currentTrailId = data?.currentTrailId ?? null
    if (this.currentTrailId && !this.trails.has(this.currentTrailId)) this.currentTrailId = null
    this.activeSpaceId = data?.activeSpaceId ?? this.currentTrail?.spaceId ?? null
    if (this.activeSpaceId && !this.spaces.has(this.activeSpaceId)) this.activeSpaceId = null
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
    return [...this.nodes.values()]
      .filter((n) => n.trailId === trailId && n.parentId === nodeId)
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  trailNodes(trailId: string): TrailNode[] {
    return [...this.nodes.values()]
      .filter((n) => n.trailId === trailId)
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  foldersInSpace(spaceId: string): Folder[] {
    return [...this.folders.values()]
      .filter((f) => f.spaceId === spaceId)
      .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  trailsInFolder(folderId: string): Trail[] {
    return [...this.trails.values()]
      .filter((t) => t.folderId === folderId)
      .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  rootTrailsInSpace(spaceId: string): Trail[] {
    return [...this.trails.values()]
      .filter((t) => t.spaceId === spaceId && t.folderId === null)
      .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  trailsInSpace(spaceId: string): Trail[] {
    return [...this.trails.values()]
      .filter((t) => t.spaceId === spaceId)
      .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  /** Folders and unfiled trails in their unified top-level display order. */
  topItems(spaceId: string): ({ kind: 'folder'; item: Folder } | { kind: 'trail'; item: Trail })[] {
    return [
      ...this.foldersInSpace(spaceId).map((item) => ({ kind: 'folder' as const, item })),
      ...this.rootTrailsInSpace(spaceId).map((item) => ({ kind: 'trail' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
  }

  /** An order value that puts an item above every other top-level item in the space. */
  private topOrder(spaceId: string, except?: string): number {
    const others = this.topItems(spaceId).filter((x) => x.item.id !== except)
    return others.length ? others[0].item.order - 1 : 0
  }

  private topOrderInFolder(folderId: string, except?: string): number {
    const others = this.trailsInFolder(folderId).filter((t) => t.id !== except)
    return others.length ? others[0].order - 1 : 0
  }

  /** The trail immediately below `trailId` in its container, or null if it's last. */
  afterTrailId(trailId: string): string | null {
    const trail = this.trails.get(trailId)
    if (!trail) return null
    const list = trail.folderId ? this.trailsInFolder(trail.folderId) : this.rootTrailsInSpace(trail.spaceId)
    const i = list.findIndex((t) => t.id === trailId)
    return i >= 0 ? (list[i + 1]?.id ?? null) : null
  }

  /** The slot immediately after `trail` in its container (folder or top level). */
  afterTrailTarget(trailId: string): { folderId: string | null; before: TopRef | null } {
    const trail = this.trails.get(trailId)
    if (!trail) return { folderId: null, before: null }
    if (trail.folderId) {
      const list = this.trailsInFolder(trail.folderId)
      const next = list[list.findIndex((t) => t.id === trailId) + 1]
      return { folderId: trail.folderId, before: next ? { kind: 'trail', id: next.id } : null }
    }
    const list = this.topItems(trail.spaceId)
    const next = list[list.findIndex((x) => x.kind === 'trail' && x.item.id === trailId) + 1]
    return { folderId: null, before: next ? { kind: next.kind, id: next.item.id } : null }
  }

  /**
   * Moves a trail into `folderId` (or top level when null), placed right before
   * `before` (or last when null). Renumbers the destination container.
   */
  moveTrailToFolder(trailId: string, folderId: string | null, before: TopRef | null = null): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    if (folderId !== null) {
      const folder = this.folders.get(folderId)
      if (!folder || folder.spaceId !== trail.spaceId) return
    }
    if (before && before.kind === 'trail' && before.id === trailId) return

    const changedFolder = trail.folderId !== folderId
    trail.folderId = folderId
    if (changedFolder) this.markTrail(trail)

    if (folderId !== null) {
      const list = this.trailsInFolder(folderId).filter((t) => t.id !== trailId)
      const at = before?.kind === 'trail' ? list.findIndex((t) => t.id === before.id) : -1
      list.splice(at < 0 ? list.length : at, 0, trail)
      list.forEach((t, i) => {
        if (t.order !== i) {
          t.order = i
          this.markTrail(t)
        }
      })
    } else {
      const list = this.topItems(trail.spaceId).filter((x) => !(x.kind === 'trail' && x.item.id === trailId))
      const at = before ? list.findIndex((x) => x.kind === before.kind && x.item.id === before.id) : -1
      list.splice(at < 0 ? list.length : at, 0, { kind: 'trail', item: trail })
      this.renumberTop(list)
    }
  }

  /**
   * Drag and drop: puts a trail just before `beforeTrailId` (in that trail's
   * folder, or top level), or last at top level when null.
   */
  reorderTrail(trailId: string, beforeTrailId: string | null): void {
    const target = beforeTrailId ? this.trails.get(beforeTrailId) : undefined
    this.moveTrailToFolder(
      trailId,
      target?.folderId ?? null,
      beforeTrailId ? { kind: 'trail', id: beforeTrailId } : null
    )
  }

  /** Reorders a folder among top-level items in its space, before `before` or last. */
  reorderFolder(folderId: string, before: TopRef | null): void {
    const folder = this.folders.get(folderId)
    if (!folder || (before?.kind === 'folder' && before.id === folderId)) return
    const list = this.topItems(folder.spaceId).filter((x) => !(x.kind === 'folder' && x.item.id === folderId))
    const at = before ? list.findIndex((x) => x.kind === before.kind && x.item.id === before.id) : -1
    list.splice(at < 0 ? list.length : at, 0, { kind: 'folder', item: folder })
    this.renumberTop(list)
  }

  private renumberTop(list: ({ kind: 'folder'; item: Folder } | { kind: 'trail'; item: Trail })[]): void {
    list.forEach((x, i) => {
      if (x.item.order !== i) {
        x.item.order = i
        if (x.kind === 'folder') this.markFolder(x.item)
        else this.markTrail(x.item)
      }
    })
  }

  /** The trail you used most recently in a space, to land on after one goes. */
  recentTrail(spaceId: string): Trail | undefined {
    return this.trailsInSpace(spaceId).reduce<Trail | undefined>(
      (best, t) => (!best || t.lastUsedAt > best.lastUsedAt ? t : best),
      undefined
    )
  }

  /** All node ids in the subtree rooted at nodeId, including it. */
  subtree(nodeId: string): string[] {
    const node = this.nodes.get(nodeId)
    if (!node) return []
    const out = [nodeId]
    for (const c of this.children(nodeId, node.trailId)) out.push(...this.subtree(c.id))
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
      isolated: false,
      order: (all.at(-1)?.order ?? -1) + 1,
      currentTrailId: null,
      createdAt: this.now()
    }
    this.spaces.set(space.id, space)
    this.dirtySpaces.add(space.id)
    return space
  }

  updateSpace(spaceId: string, patch: Partial<Pick<Space, 'name' | 'icon' | 'hue' | 'isolated'>>): void {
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
    const goneTrails = new Set(this.trailsInSpace(spaceId).map((t) => t.id))
    for (const t of this.trailsInSpace(spaceId)) {
      for (const n of this.trailNodes(t.id)) {
        this.detours.delete(n.id)
        this.deleteNode(n.id)
        removed.push(n.id)
      }
      this.trails.delete(t.id)
      this.dirtyTrails.delete(t.id)
      this.deletedTrails.add(t.id)
    }
    for (const f of this.foldersInSpace(spaceId)) {
      this.folders.delete(f.id)
      this.dirtyFolders.delete(f.id)
      this.deletedFolders.add(f.id)
    }
    // Undo records pointing into this space can no longer be restored.
    this.undoStack = this.undoStack.filter(
      (r) =>
        r.folder?.spaceId !== spaceId &&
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
    trail.order = this.topOrder(spaceId)
    trail.spaceId = spaceId
    this.markTrail(trail)
    target.currentTrailId = trailId
    this.dirtySpaces.add(spaceId)
    if (this.currentTrailId === trailId) {
      this.setCurrentTrail(this.recentTrail(from)?.id ?? null, from)
    }
  }

  // ── folders ────────────────────────────────────────────────

  createFolder(spaceId: string, name = 'New folder'): Folder {
    const folder: Folder = {
      id: this.newId(),
      spaceId,
      name: name.trim() || 'New folder',
      collapsed: false,
      order: this.topOrder(spaceId),
      createdAt: this.now()
    }
    this.folders.set(folder.id, folder)
    this.markFolder(folder)
    return folder
  }

  /** Creates a folder right where `trailId` sits and moves the trail into it. */
  createFolderWithTrail(trailId: string, name = 'New folder'): Folder | null {
    const trail = this.trails.get(trailId)
    if (!trail) return null
    const spaceId = trail.spaceId
    const top = this.topItems(spaceId)
    let before: TopRef | null = null
    if (trail.folderId) {
      const fi = top.findIndex((x) => x.kind === 'folder' && x.item.id === trail.folderId)
      const next = fi >= 0 ? top[fi + 1] : undefined
      before = next ? { kind: next.kind, id: next.item.id } : null
    } else {
      const ti = top.findIndex((x) => x.kind === 'trail' && x.item.id === trailId)
      const next = ti >= 0 ? top[ti + 1] : undefined
      before = next ? { kind: next.kind, id: next.item.id } : null
    }
    const folder = this.createFolder(spaceId, name)
    this.reorderFolder(folder.id, before)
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
    folder.order = this.topOrder(spaceId)
    folder.spaceId = spaceId
    this.markFolder(folder)
    let movedCurrent = false
    for (const t of trails) {
      t.spaceId = spaceId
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

  /** Deletes the folder and moves its trails out to the top level right where it stood. */
  ungroupFolder(folderId: string): void {
    const folder = this.folders.get(folderId)
    if (!folder) return
    const trails = this.trailsInFolder(folderId)
    const top = this.topItems(folder.spaceId)
    const idx = top.findIndex((x) => x.kind === 'folder' && x.item.id === folderId)
    for (const t of trails) {
      t.folderId = null
      this.markTrail(t)
    }
    const nextTop = [...top]
    if (idx >= 0) nextTop.splice(idx, 1, ...trails.map((item) => ({ kind: 'trail' as const, item })))
    else nextTop.push(...trails.map((item) => ({ kind: 'trail' as const, item })))
    this.folders.delete(folderId)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    this.renumberTop(nextTop)
  }

  /** Closes a folder and all trails inside it (undoable if it contained any pages). Returns removed node ids. */
  closeFolder(folderId: string): string[] {
    const folder = this.folders.get(folderId)
    if (!folder) return []
    const trails = this.trailsInFolder(folderId)
    const record: ClosedRecord = {
      label: folder.name || 'Folder',
      folder: { ...folder },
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
      this.deletedTrails.add(t.id)
      this.dirtyTrails.delete(t.id)
      if (this.currentTrailId === t.id) closedCurrent = true
    }
    this.folders.delete(folderId)
    this.dirtyFolders.delete(folderId)
    this.deletedFolders.add(folderId)
    if (closedCurrent) {
      this.setCurrentTrail(this.recentTrail(folder.spaceId)?.id ?? null, folder.spaceId)
    }
    if (record.nodes.length) this.pushRecord(record)
    return removedNodes
  }

  createTrail(spaceId: string, folderId: string | null = null): Trail {
    const validFolder = folderId && this.folders.get(folderId)?.spaceId === spaceId ? folderId : null
    if (validFolder) this.setFolderCollapsed(validFolder, false)
    const trail = this.makeTrail(spaceId, validFolder)
    this.setCurrentTrail(trail.id)
    return trail
  }

  private makeTrail(spaceId: string, folderId: string | null = null): Trail {
    const t = this.now()
    const trail: Trail = {
      id: this.newId(),
      spaceId,
      folderId,
      title: '',
      customTitle: false,
      collapsed: false,
      currentNodeId: null,
      createdAt: t,
      lastUsedAt: t,
      order: folderId ? this.topOrderInFolder(folderId) : this.topOrder(spaceId)
    }
    this.trails.set(trail.id, trail)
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
      const copyTrail = this.createTrail(trail.spaceId, slot.folderId)
      this.moveTrailToFolder(copyTrail.id, slot.folderId, slot.before)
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
    const trail = this.trails.get(node.trailId)
    if (trail && !trail.customTitle && patch.title !== undefined) {
      const root = this.children(null, trail.id)[0]
      if (root?.id === node.id) {
        trail.title = node.title
        this.markTrail(trail)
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
    opts?: { folderId?: string | null; beforeFolderId?: string | null }
  ): boolean {
    const node = this.nodes.get(nodeId)
    const source = node && this.trails.get(node.trailId)
    if (!node || !source || parentId === node.parentId) return false
    const branch = this.subtree(nodeId)
    if (parentId && (branch.includes(parentId) || !this.nodes.has(parentId))) return false
    if (!parentId && this.trailNodes(source.id).length === branch.length) return false

    const target = parentId ? this.trails.get(this.nodes.get(parentId)!.trailId)! : this.makeTrail(source.spaceId)
    if (!parentId) {
      if (opts?.beforeFolderId) {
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
      this.nodes.get(id)!.trailId = target.id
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
    for (const n of this.trailNodes(trailId)) this.revertDetour(n.id)
    const record = this.beginRecord(trail.title || 'Trail', trail)
    record.trails.push({ ...trail })
    for (const n of this.trailNodes(trailId)) {
      record.nodes.push(n)
      this.deleteNode(n.id)
    }
    this.trails.delete(trailId)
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
    if (r.folder) {
      this.folders.set(r.folder.id, r.folder)
      this.deletedFolders.delete(r.folder.id)
      this.markFolder(r.folder)
    }
    for (const t of r.trails) {
      if (t.folderId && !this.folders.has(t.folderId)) t.folderId = null
      this.trails.set(t.id, t)
      this.deletedTrails.delete(t.id)
      this.markTrail(t)
    }
    for (const n of r.nodes) {
      this.nodes.set(n.id, n)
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

  drainChanges(): Changes {
    const c: Changes = {
      spaces: [...this.dirtySpaces].map((id) => this.spaces.get(id)!).filter(Boolean),
      deletedSpaceIds: [...this.deletedSpaces],
      folders: [...this.dirtyFolders].map((id) => this.folders.get(id)!).filter(Boolean),
      deletedFolderIds: [...this.deletedFolders],
      trails: [...this.dirtyTrails].map((id) => this.trails.get(id)!).filter(Boolean),
      nodes: [...this.dirtyNodes].map((id) => this.nodes.get(id)!).filter(Boolean),
      deletedTrailIds: [...this.deletedTrails],
      deletedNodeIds: [...this.deletedNodes]
    }
    this.dirtySpaces.clear()
    this.deletedSpaces.clear()
    this.dirtyFolders.clear()
    this.deletedFolders.clear()
    this.dirtyTrails.clear()
    this.dirtyNodes.clear()
    this.deletedTrails.clear()
    this.deletedNodes.clear()
    return c
  }

  // ── internals ──────────────────────────────────────────────

  private beginRecord(label: string, trail: Trail): ClosedRecord {
    return {
      label,
      folder: null,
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

  private markFolder(f: Folder): void {
    this.dirtyFolders.add(f.id)
  }

  private markTrail(t: Trail): void {
    this.dirtyTrails.add(t.id)
  }
}
