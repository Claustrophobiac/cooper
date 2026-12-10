import { randomUUID } from 'node:crypto'
import type { CloseMode, Space, Trail, TrailNode } from '../shared/types'

/** Everything a close removed or moved, so it can be put back. */
interface ClosedRecord {
  label: string
  trail: Trail | null
  nodes: TrailNode[]
  reparented: { id: string; parentId: string | null }[]
  prevTrailId: string | null
  prevNodeId: string | null
  prevTrailCurrent: { trailId: string; nodeId: string | null } | null
}

export interface Changes {
  spaces: Space[]
  deletedSpaceIds: string[]
  trails: Trail[]
  nodes: TrailNode[]
  deletedTrailIds: string[]
  deletedNodeIds: string[]
}

export interface EngineData {
  spaces: Space[]
  trails: Trail[]
  nodes: TrailNode[]
  currentTrailId?: string | null
  activeSpaceId?: string | null
}

const UNDO_LIMIT = 20
/** Hues new spaces cycle through: olive, blue, rose, teal, amber, violet, green, coral. */
export const SPACE_HUES = [110, 250, 10, 190, 75, 295, 145, 35]

/**
 * The trail model: Space → Trails → Nodes (a tree per trail).
 * Pure state, no Electron, so it can be unit tested.
 */
export class TrailEngine {
  spaces = new Map<string, Space>()
  trails = new Map<string, Trail>()
  nodes = new Map<string, TrailNode>()
  currentTrailId: string | null = null
  activeSpaceId: string | null = null

  private undoStack: ClosedRecord[] = []
  /** Nodes inside a sign-in/payment flow → the page they started on. */
  private detours = new Map<string, Pick<TrailNode, 'url' | 'title' | 'favicon'>>()
  private dirtySpaces = new Set<string>()
  private dirtyTrails = new Set<string>()
  private dirtyNodes = new Set<string>()
  private deletedTrails = new Set<string>()
  private deletedNodes = new Set<string>()
  private deletedSpaces = new Set<string>()

  constructor(
    data?: EngineData,
    private now: () => number = Date.now,
    private newId: () => string = randomUUID
  ) {
    for (const s of data?.spaces ?? []) this.spaces.set(s.id, s)
    for (const t of data?.trails ?? []) this.trails.set(t.id, t)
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

  trailsInSpace(spaceId: string): Trail[] {
    return [...this.trails.values()]
      .filter((t) => t.spaceId === spaceId)
      .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
  }

  /** An order value that puts a trail above every other in the space. */
  private topOrder(spaceId: string, except?: string): number {
    const others = this.trailsInSpace(spaceId).filter((t) => t.id !== except)
    return others.length ? others[0].order - 1 : 0
  }

  /**
   * Drag and drop: puts a trail just before `beforeTrailId`, or last when
   * null. Renumbers the space so orders stay simple integers.
   */
  reorderTrail(trailId: string, beforeTrailId: string | null): void {
    const trail = this.trails.get(trailId)
    if (!trail || trailId === beforeTrailId) return
    const list = this.trailsInSpace(trail.spaceId).filter((t) => t.id !== trailId)
    const at = beforeTrailId ? list.findIndex((t) => t.id === beforeTrailId) : -1
    list.splice(at < 0 ? list.length : at, 0, trail)
    list.forEach((t, i) => {
      if (t.order !== i) {
        t.order = i
        this.markTrail(t)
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
    // Undo records pointing into this space can no longer be restored.
    this.undoStack = this.undoStack.filter(
      (r) => r.trail?.spaceId !== spaceId && !goneTrails.has(r.prevTrailCurrent?.trailId ?? '')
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
    trail.order = this.topOrder(spaceId)
    trail.spaceId = spaceId
    this.markTrail(trail)
    target.currentTrailId = trailId
    this.dirtySpaces.add(spaceId)
    if (this.currentTrailId === trailId) {
      this.setCurrentTrail(this.recentTrail(from)?.id ?? null, from)
    }
  }

  createTrail(spaceId: string): Trail {
    const trail = this.makeTrail(spaceId)
    this.setCurrentTrail(trail.id)
    return trail
  }

  private makeTrail(spaceId: string): Trail {
    const t = this.now()
    const trail: Trail = {
      id: this.newId(),
      spaceId,
      title: '',
      customTitle: false,
      collapsed: false,
      currentNodeId: null,
      createdAt: t,
      lastUsedAt: t,
      order: this.topOrder(spaceId)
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

  select(nodeId: string): TrailNode | null {
    const node = this.nodes.get(nodeId)
    const trail = node && this.trails.get(node.trailId)
    if (!node || !trail) return null
    const t = this.now()
    node.lastVisitedAt = t
    trail.currentNodeId = node.id
    trail.lastUsedAt = t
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
  moveNode(nodeId: string, parentId: string | null, beforeTrailId: string | null = null): boolean {
    const node = this.nodes.get(nodeId)
    const source = node && this.trails.get(node.trailId)
    if (!node || !source || parentId === node.parentId) return false
    const branch = this.subtree(nodeId)
    if (parentId && (branch.includes(parentId) || !this.nodes.has(parentId))) return false
    if (!parentId && this.trailNodes(source.id).length === branch.length) return false

    const target = parentId ? this.trails.get(this.nodes.get(parentId)!.trailId)! : this.makeTrail(source.spaceId)
    if (!parentId) this.reorderTrail(target.id, beforeTrailId)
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
    record.trail = { ...trail }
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
    if (r.trail) {
      this.trails.set(r.trail.id, r.trail)
      this.deletedTrails.delete(r.trail.id)
      this.markTrail(r.trail)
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
      trails: [...this.dirtyTrails].map((id) => this.trails.get(id)!).filter(Boolean),
      nodes: [...this.dirtyNodes].map((id) => this.nodes.get(id)!).filter(Boolean),
      deletedTrailIds: [...this.deletedTrails],
      deletedNodeIds: [...this.deletedNodes]
    }
    this.dirtySpaces.clear()
    this.deletedSpaces.clear()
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
      trail: null,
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

  private markTrail(t: Trail): void {
    this.dirtyTrails.add(t.id)
  }
}
