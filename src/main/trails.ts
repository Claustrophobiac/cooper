import { randomUUID } from 'node:crypto'
import type { Space, Trail, TrailNode } from '../shared/types'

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
}

const UNDO_LIMIT = 20

/**
 * The trail model: Space → Trails → Nodes (a tree per trail).
 * Pure state, no Electron, so it can be unit tested.
 */
export class TrailEngine {
  spaces = new Map<string, Space>()
  trails = new Map<string, Trail>()
  nodes = new Map<string, TrailNode>()
  currentTrailId: string | null = null

  private undoStack: ClosedRecord[] = []
  /** Nodes inside a sign-in/payment flow → the page they started on. */
  private detours = new Map<string, Pick<TrailNode, 'url' | 'title' | 'favicon'>>()
  private dirtySpaces = new Set<string>()
  private dirtyTrails = new Set<string>()
  private dirtyNodes = new Set<string>()
  private deletedTrails = new Set<string>()
  private deletedNodes = new Set<string>()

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
  }

  // ── queries ────────────────────────────────────────────────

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
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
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

  ensureSpace(name = 'Personal'): Space {
    const first = [...this.spaces.values()].sort((a, b) => a.order - b.order)[0]
    if (first) return first
    const space: Space = { id: this.newId(), name, isolated: false, order: 0, createdAt: this.now() }
    this.spaces.set(space.id, space)
    this.dirtySpaces.add(space.id)
    return space
  }

  createTrail(spaceId: string): Trail {
    const t = this.now()
    const trail: Trail = {
      id: this.newId(),
      spaceId,
      title: '',
      customTitle: false,
      collapsed: false,
      currentNodeId: null,
      createdAt: t,
      lastUsedAt: t
    }
    this.trails.set(trail.id, trail)
    this.currentTrailId = trail.id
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
    this.currentTrailId = trail.id
    this.dirtyNodes.add(node.id)
    this.markTrail(trail)
    return node
  }

  selectTrail(trailId: string): void {
    const trail = this.trails.get(trailId)
    if (!trail) return
    this.currentTrailId = trailId
  }

  updateNode(nodeId: string, patch: Partial<Pick<TrailNode, 'url' | 'title' | 'favicon'>>): void {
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

  // ── closing & undo ─────────────────────────────────────────

  /**
   * Closes a node. Default removes its whole branch; with
   * `promoteChildren` only the node goes and its children move up.
   */
  closeNode(nodeId: string, promoteChildren: boolean): void {
    const node = this.nodes.get(nodeId)
    const trail = node && this.trails.get(node.trailId)
    if (!node || !trail) return

    const removed = promoteChildren ? [nodeId] : this.subtree(nodeId)
    removed.forEach((id) => this.revertDetour(id))
    const record = this.beginRecord(node.title || node.url, trail)

    if (promoteChildren) {
      for (const c of this.children(nodeId, trail.id)) {
        record.reparented.push({ id: c.id, parentId: c.parentId })
        c.parentId = node.parentId
        this.dirtyNodes.add(c.id)
      }
    }

    if (trail.currentNodeId && removed.includes(trail.currentNodeId)) {
      const firstPromoted = promoteChildren ? record.reparented[0]?.id : undefined
      const fallback =
        node.parentId ??
        firstPromoted ??
        this.children(null, trail.id).find((r) => r.id !== nodeId)?.id ??
        null
      trail.currentNodeId = fallback
      this.markTrail(trail)
    }

    for (const id of removed) {
      record.nodes.push(this.nodes.get(id)!)
      this.deleteNode(id)
    }

    // Root replaced by promotion: re-title from the new first root.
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
      this.currentTrailId = this.trailsInSpace(trail.spaceId)[0]?.id ?? null
    }
    this.pushRecord(record)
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
    this.currentTrailId = r.prevTrailId
    return r.prevNodeId
  }

  peekUndoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null
  }

  // ── persistence hooks ──────────────────────────────────────

  drainChanges(): Changes {
    const c: Changes = {
      spaces: [...this.dirtySpaces].map((id) => this.spaces.get(id)!).filter(Boolean),
      trails: [...this.dirtyTrails].map((id) => this.trails.get(id)!).filter(Boolean),
      nodes: [...this.dirtyNodes].map((id) => this.nodes.get(id)!).filter(Boolean),
      deletedTrailIds: [...this.deletedTrails],
      deletedNodeIds: [...this.deletedNodes]
    }
    this.dirtySpaces.clear()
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

  private markTrail(t: Trail): void {
    this.dirtyTrails.add(t.id)
  }
}
