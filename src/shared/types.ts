export interface Space {
  id: string
  name: string
  /** Opt-in: separate cookies/storage for this space. */
  isolated: boolean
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
  ready(): Promise<Snapshot>
  onState(cb: (s: Snapshot) => void): () => void
  onCommand(cb: (c: UiCommand) => void): () => void
}
