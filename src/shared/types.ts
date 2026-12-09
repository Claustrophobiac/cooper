export interface Space {
  id: string
  name: string
  /** A letter or emoji shown in the space switcher. Empty = first letter of name. */
  icon: string
  /** Tint of the sidebar for this space (OKLCH hue, 0–360). */
  hue: number
  /** Opt-in: separate cookies/storage for this space. */
  isolated: boolean
  /** The trail you were on last time you were in this space. */
  currentTrailId: string | null
  order: number
  createdAt: number
}

export interface Trail {
  id: string
  spaceId: string
  title: string
  /** True once the user renamed it; auto-titling stops. */
  customTitle: boolean
  collapsed: boolean
  currentNodeId: string | null
  createdAt: number
  lastUsedAt: number
}

export interface TrailNode {
  id: string
  trailId: string
  parentId: string | null
  url: string
  title: string
  favicon: string | null
  createdAt: number
  lastVisitedAt: number
}

export interface TrailWithNodes extends Trail {
  nodes: TrailNode[]
}

export interface SearchHit {
  nodeId: string
  trailId: string
  spaceId: string
  title: string
  url: string
  favicon: string | null
  trailTitle: string
  spaceName: string
  spaceHue: number
  lastSeen: number
  score: number
}

export interface Snapshot {
  spaces: Space[]
  activeSpaceId: string
  /** Trails of the active space, most recently used first. */
  trails: TrailWithNodes[]
  currentTrailId: string | null
  currentNodeId: string | null
  liveNodeIds: string[]
  loadingNodeIds: string[]
  /** Nodes in the middle of a sign-in or payment flow. */
  detourNodeIds: string[]
  canGoBack: boolean
  canGoForward: boolean
  canUndoClose: boolean
  sidebarVisible: boolean
}

/** Commands main asks the sidebar UI to perform. */
export type UiCommand =
  | { type: 'edit-trail'; trailId: string }
  | { type: 'edit-node'; nodeId: string }
  | { type: 'closed'; label: string }
  | { type: 'rename-space'; spaceId: string }
  | { type: 'palette-open' }

export interface CooperApi {
  newTrail(): Promise<void>
  submitTrail(trailId: string, input: string): Promise<void>
  selectNode(nodeId: string): Promise<void>
  navigateNode(nodeId: string, input: string): Promise<void>
  closeNode(nodeId: string, promoteChildren: boolean): Promise<void>
  closeTrail(trailId: string): Promise<void>
  renameTrail(trailId: string, title: string): Promise<void>
  toggleTrail(trailId: string): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  reload(): Promise<void>
  undoClose(): Promise<void>
  toggleSidebar(): Promise<void>
  switchSpace(spaceId: string): Promise<void>
  createSpace(): Promise<void>
  renameSpace(spaceId: string, name: string): Promise<void>
  /** Opens the native right-click menu for a space. */
  spaceMenu(spaceId: string): Promise<void>
  moveTrail(trailId: string, spaceId: string): Promise<void>
  setSpaceIsolated(spaceId: string, isolated: boolean): Promise<void>
  openPalette(): Promise<void>
  closePalette(): Promise<void>
  search(query: string): Promise<SearchHit[]>
  /** Opens a search result; `newTrail` opens its page as a fresh trail. */
  openResult(nodeId: string, newTrail: boolean): Promise<void>
  /** Opens typed text (address or search) as a new trail. */
  openInput(input: string): Promise<void>
  ready(): Promise<Snapshot>
  onState(cb: (s: Snapshot) => void): () => void
  onCommand(cb: (c: UiCommand) => void): () => void
}
