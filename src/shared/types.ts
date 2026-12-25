/** How much a close removes: the page alone (its oldest child takes its place), or it and everything under it. */
export type CloseMode = 'page' | 'branch'

import type { Colorway, PermissionDecision, SearchEngineId, Settings, SitePermissionKind } from './settings'

/** The colors a space can take (OKLCH hues), in the order new spaces get them. */
export const SPACE_HUES = [110, 250, 10, 190, 75, 295, 145, 35]
/** The range a profile's vividness can take: enough to choose a mood, never enough to break contrast. */
export const SPACE_VIVID_MIN = 0.4
export const SPACE_VIVID_MAX = 1.4

export interface CheckpointSummary {
  archiveName?: string
  undoable?: boolean
  id: string
  createdAt: number
  tabs: number
}

export interface Space {
  id: string
  name: string
  /** A letter or emoji shown in the space switcher. Empty = first letter of name. */
  icon: string
  /** Tint of the sidebar for this space (OKLCH hue, 0–360). */
  hue: number
  /** How vivid that tint is, as a multiple of the default chroma (0.4–1.4). Lightness never changes. */
  vivid: number
  /** Opt-in: separate cookies/storage for this space. */
  isolated: boolean
  /** The path you were on last time you were in this space. */
  currentPathId: string | null
  order: number
  createdAt: number
}

/** A sidebar Space (section / habit) inside a profile, above folders and paths. */
export interface Section {
  id: string
  spaceId: string
  name: string
  /** Empty = default stack icon; 'icon:<id>' = built-in icon; otherwise an emoji string. */
  icon: string
  collapsed: boolean
  /** Position among top-level items in the profile, lowest first. */
  order: number
  createdAt: number
}

export interface Folder {
  domains?: string[]
  id: string
  spaceId: string
  /** Sidebar Space this folder lives in, or null if at the profile's top level. */
  sectionId: string | null
  name: string
  /** Empty = the folder icon; 'icon:<id>' = built-in icon; otherwise an emoji string. */
  icon: string
  collapsed: boolean
  /** Position in its container (top level or its Space), lowest first. */
  order: number
  createdAt: number
}

/** An Arc-style pinned favorite tab at the top of a profile's sidebar. */
export interface Pin {
  id: string
  spaceId: string
  /** The home URL this pin resets back to. */
  pinnedUrl: string
  /** The current URL loaded in this pinned tab. */
  url: string
  title: string
  customTitle: boolean
  favicon: string | null
  /** Position inside the profile's pin grid, lowest first. */
  order: number
  createdAt: number
}

export interface Path {
  manualPlacement?: boolean
  id: string
  spaceId: string
  /** Sidebar Space this path lives in when not inside a folder, or null. */
  sectionId: string | null
  /** Folder this path lives in, or null if not inside a folder. */
  folderId: string | null
  title: string
  /** True once the user renamed it; auto-titling stops. */
  customTitle: boolean
  collapsed: boolean
  currentNodeId: string | null
  createdAt: number
  lastUsedAt: number
  /** Position in its container (top level, its Space, or its folder), lowest first. */
  order: number
}

export type ItemRef = { kind: 'section' | 'folder' | 'path'; id: string }
export type PlacePos = 'before' | 'after'
/** Where a pin dragged into the sidebar lands: a spot in the list, or as a child of a page. */
export type UnpinPlace =
  | { folderId: string | null; sectionId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  | { parentNodeId: string }

export interface PathNode {
  id: string
  pathId: string
  parentId: string | null
  url: string
  title: string
  favicon: string | null
  keepLoaded?: boolean
  /** Where you'd scrolled to, restored when an unloaded page reloads. */
  scrollY: number
  createdAt: number
  lastVisitedAt: number
}

export interface PathWithNodes extends Path {
  nodes: PathNode[]
}

export interface DownloadInfo {
  id: string
  filename: string
  url: string
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  received: number
  total: number
  savePath: string
  startedAt: number
  /** Finished, but the file isn't where it was saved any more. */
  missing?: boolean
}

export interface ExtensionInfo {
  id: string
  name: string
  version: string
  /** True when loaded from a local folder instead of the Chrome Web Store. */
  unpacked?: boolean
  /** Local folder path for unpacked extensions. */
  path?: string
  /** Set when a remembered unpacked extension failed to load. */
  error?: string
  /** The extension's own app icon, as a data: URL. */
  icon?: string
}

export interface UnpackedExtensionResult {
  extensions: ExtensionInfo[]
  canceled?: boolean
  error?: string
  loadedName?: string
  reloaded?: boolean
}

export interface FindResult {
  active: number
  total: number
}

export interface SearchHit {
  nodeId: string
  pathId: string
  spaceId: string
  title: string
  url: string
  favicon: string | null
  pathTitle: string
  spaceName: string
  spaceHue: number
  lastSeen: number
  score: number
  /** 'history' when matched from imported browser history rather than a sidebar path node. */
  source?: 'path' | 'history'
}

export interface ImportedHistoryItem {
  url: string
  title: string
  visitCount: number
  lastVisitedAt: number
  source: string
  batchId?: string
}

export type WelcomeMode = 'welcome' | 'import'

export interface DetectedBrowserProfile {
  id: string
  browserId: string
  browserName: string
  profileName: string
  profilePath: string
  kind: 'chromium' | 'arc' | 'firefox'
  capabilities: {
    openTabs: boolean
    bookmarks: boolean
    pins: boolean
    history: boolean
    searchShortcuts: boolean
    passwords: boolean
    extensions: boolean
  }
}

export interface DetectedExtension {
  id: string
  name: string
  version: string
  storeUrl: string
  installed: boolean
  passwordManager?: boolean
  unsupportedReason?: string
}

export interface ImportRequest {
  profileId: string
  openTabs?: boolean
  bookmarks: boolean
  pins: boolean
  history: boolean
  searchShortcuts: boolean
  passwords?: boolean
  targetSpaceId?: string | 'new'
  newSpaceName?: string
}

/** The most recent browser import that can still be undone. */
export interface ImportRecord {
  batchId: string
  /** e.g. "Dia · Personal" */
  label: string
  createdAt: number
}

export interface ImportResult {
  browserName: string
  profileName: string
  openTabsAdded: number
  openTabGroupsAdded: number
  pinsAdded: number
  foldersAdded: number
  pathsAdded: number
  historyAdded: number
  shortcutsAdded: number
  searchEngineUpdated: boolean
  passwordsAdded: number
  passwordsNote?: string
  detectedExtensions: DetectedExtension[]
  batchId: string | null
  error?: string
}

/** Below a new path's address row: query completions, then known pages. */
export interface Suggestions {
  searches: string[]
  pages: SearchHit[]
}

/** A downscaled shot of the page behind the peek card, in window coordinates. */
export interface PeekBackdrop {
  url: string
  x: number
  y: number
  width: number
  height: number
}

export interface SectionSummary extends Section {
  folderCount: number
  pathCount: number
}

export type ReleaseChannel = 'stable' | 'beta' | 'dev'

export type UpdateStatus =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

export interface UpdateState {
  channel: ReleaseChannel
  currentVersion: string
  status: UpdateStatus
  version: string | null
  /** 0–100 while downloading, null otherwise. */
  progress: number | null
  releaseUrl: string | null
  /** True on unsigned/ad-hoc macOS builds where Squirrel.Mac cannot auto-replace the app bundle. */
  manualDownload: boolean
  backgroundDownload?: boolean
  criticalReminder?: boolean
  checkedAt: number | null
  error: string | null
}

/** What the label by the cursor says a modified link click will do. */
export type LinkHintKind = 'branch' | 'new-path' | 'peek'

/** Fixed destinations for the credits in Settings → About. */
export type AboutLink = 'creator' | 'license' | 'chromium' | 'electron' | 'credits'

export interface AppInfo {
  version: string
  channel: ReleaseChannel
  electron: string
  chrome: string
  node: string
  /** CPU architecture of the running build, e.g. arm64 or x64. */
  arch: string
  isDefaultBrowser: boolean
  counts: { spaces: number; sections: number; folders: number; paths: number; nodes: number }
}

export type DefaultBrowserStatus = 'default' | 'prompted' | 'opened-settings' | 'unsupported-dev' | 'failed'

export interface DefaultBrowserResult {
  isDefaultBrowser: boolean
  status: DefaultBrowserStatus
}

export interface PrivacyStats {
  filters: { updated: number; updating: boolean; failed: boolean }
  blockedRequests: number
  strippedLinks: number
  upgradedHttps: number
  customFilterCount: number
}

export type ClearDataScope = 'active' | 'all'

export interface PasswordOptions {
  favorite?: boolean
  scope?: string
  related?: string[]
}

export type VaultChange = 'trash' | 'restore' | 'erase' | 'favorite' | 'clearHistory'
export interface SavedPasswordSummary extends PasswordOptions {
  historyCount: number
  deletedAt?: number
  id: string
  origin: string
  host: string
  username: string
  notes: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number
  weak?: boolean
  reused?: boolean
}

export interface PasswordVaultStatus {
  unlocked: boolean
  unavailable: number
  count: number
  touchIdAvailable: boolean
  encryptionAvailable: boolean
  applePasswordsAvailable: boolean
}

export interface SavePasswordInput extends PasswordOptions {
  id?: string
  url: string
  username: string
  password: string
  notes?: string
}

export interface SettingsTarget {
  group: string
  row?: string
}

export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'paths'
  | 'browsing'
  | 'profiles'
  | 'privacy'
  | 'passwords'
  | 'extensions'
  | 'shortcuts'
  | 'developer'
  | 'whatsnew'
  | 'about'

export type MediaSourceKind = 'node' | 'pin'

export type MediaControlAction = 'toggle' | 'prev' | 'next' | 'mute' | 'seek' | 'focus' | 'dismiss' | 'float'

export interface MediaSessionInfo {
  /** Unique key: `node:<id>` or `pin:<id>`. */
  id: string
  kind: MediaSourceKind
  targetId: string
  spaceId: string
  /** True when this media tab is the one currently shown in the window. */
  isActiveTab: boolean
  /** True when this tab's video is currently popped out in the floating video window. */
  floating?: boolean
  title: string
  subtitle: string
  artwork: string | null
  favicon: string | null
  url: string
  playing: boolean
  muted: boolean
  hasVideo: boolean
  currentTime: number
  duration: number
  playbackRate: number
  updatedAt: number
  canPrevious: boolean
  canNext: boolean
  lastPlayedAt: number
}

export interface Snapshot {
  spaces: Space[]
  activeSpaceId: string
  /** Pinned favorite tabs at the top of the active profile's sidebar, in display order. */
  pins: (Pin & { unread?: { count: string; color: string; native: boolean } })[]
  /** Currently active pinned tab, or null when viewing a path page. */
  activePinId: string | null
  livePinIds: string[]
  signInIds?: string[]
  loadingPinIds: string[]
  audiblePinIds: string[]
  mutedPinIds: string[]
  /** Sidebar Spaces (sections) of the active profile, in display order. */
  sections: Section[]
  /** Folders of the active space, in display order. */
  folders: Folder[]
  /** Paths of the active space, in display order. */
  paths: PathWithNodes[]
  currentPathId: string | null
  currentNodeId: string | null
  liveNodeIds: string[]
  loadingNodeIds: string[]
  /** Estimated load progress (0–1) for pages that are loading. */
  loadProgress: Record<string, number>
  /** Pages playing sound. */
  audibleNodeIds: string[]
  /** Pages muted from their row. */
  mutedNodeIds: string[]
  /** Nodes in the middle of a sign-in or payment flow. */
  detourNodeIds: string[]
  canGoBack: boolean
  canGoForward: boolean
  canUndoClose: boolean
  sidebarVisible: boolean
  sidebarWidth: number
  /** Sidebar UI preferences synced live with Settings. */
  prefs: Pick<
    Settings,
    | 'pictureInPicture'
    | 'autoFoldMode'
    | 'defaultCloseMode'
    | 'cmdClickLink'
    | 'middleClickRow'
    | 'autoOpenDownloads'
    | 'alwaysShowDownloadsButton'
    | 'downloadsClickMode'
    | 'swipeSpaces'
    | 'roomierPaths'
    | 'highContrastText'
    | 'pathIcons'
    | 'snappySpaces'
    | 'reduceMotion'
    | 'siteShortcuts'
    | 'shiftReturnEngine'
    | 'returnTakesTopSuggestion'
    | 'shortcuts'
    | 'spaceSpacing'
    | 'showSpaceCounts'
    | 'pageCard'
    | 'colorway'
  >
  /** What's New has notes the user hasn't opened yet. */
  whatsNewUnseen: boolean
  /** Sidebar is hidden but shown floating because the pointer is at the edge. */
  peeking: boolean
  /** The downloads page is up, standing in for the page. */
  downloadsOpen: boolean
  /** Downloads has a row in the sidebar; it stays while you're on another page. */
  downloadsRow: boolean
  /** The settings page is up, standing in for the page. */
  settingsOpen: boolean
  /** Settings has a row in the sidebar; it stays while you're on another page. */
  settingsRow: boolean
  downloads: DownloadInfo[]
  /** Active or recently paused media playing in live tabs (nodes or pins), playing first. */
  mediaSessions: MediaSessionInfo[]
  /** Whether local Agent Access is currently enabled. */
  agentAccessEnabled: boolean
  /** Isolated background tabs currently controlled by a local agent. */
  agentTabs: AgentTabSummary[]
  agentMark?: { ids: string[]; label: string; phase: 'reading' | 'updating' | 'updated' }
  /** An agent is using its own background tabs. */
  agentBrowsing: boolean
  /** A native Agent Access approval prompt is open. */
  agentAsking: boolean
  /** Agent tab currently being watched inside Cooper, or null. */
  watchingAgentTabId: string | null
  /** Current auto-updater state (disabled in Cooper Dev). */
  update: UpdateState
}

export interface AgentTabSummary {
  id: string
  title: string
  url: string
  loading: boolean
  /** An agent is using this tab right now. */
  working?: boolean
  ownerId: string
  ownerName: string
  authenticatedOrigin?: string
}

export type AgentProviderId = 'claude' | 'codex' | 'opencode' | 'antigravity'

export interface AgentProviderStatus {
  id: AgentProviderId
  configPath: string
  setups: number
  detected: boolean
  connected: boolean
}

export interface AgentSessionSummary {
  id: string
  name: string
  lastSeenAt: number
  tabCount: number
  approvedOrigins: string[]
}

export interface AgentActivitySummary {
  id: number
  timestamp: number
  clientId: string
  clientName: string
  command: string
  outcome: 'allowed' | 'denied' | 'error'
  detail?: string
}

export type LinkPeekStep = 'opened' | 'snapshot' | 'closed' | 'expanded'

export interface LinkPeekState {
  signIn?: boolean
  open: boolean
  phase: 'opening' | 'open' | 'closing' | 'expanding'
  /** Identifies one open/close/expand run, so a late renderer ack can't act on a newer one. */
  seq: number
  /** Cooper's Reduce motion setting or the system's: the shell drops movement and keeps fades. */
  reduceMotion: boolean
  url: string
  title: string
  favicon: string | null
  backdrop: string | null
  snapshot: string | null
  loading: boolean
  /** Estimated load progress (0 to 1), stepped by load events like a path row's. */
  progress: number
  canGoBack: boolean
  canGoForward: boolean
  /** True when Peek opened from a path page and Expand will branch into that path. */
  canBranch?: boolean
  hue: number
  vivid: number
  colorway: Colorway
  pageRadius: number
  rect: { x: number; y: number; width: number; height: number }
}

export interface FloatingVideoState {
  open: boolean
  kind: MediaSourceKind
  targetId: string
  title: string
  subtitle: string
  favicon: string | null
  playing: boolean
  muted: boolean
  currentTime: number
  duration: number
  playbackRate: number
  updatedAt: number
  canPrevious: boolean
  canNext: boolean
  hue: number
  vivid: number
  colorway: Colorway
}

export interface PipSnapshot {
  /** JPEG data URL of the tab as it looked before the video floated. */
  src: string
  /** The tab's size (DIP) when captured, so the still lines up 1:1. */
  width: number
  height: number
  /** Where the video sat in that still (DIP), or null when it couldn't be found. */
  videoRect: { x: number; y: number; width: number; height: number } | null
  /** The float/return shortcut, formatted for display (empty when unbound). */
  shortcut: string
}

export type PathMenuIcon =
  | 'pin' | 'reload' | 'duplicate' | 'mute' | 'unmute' | 'unload' | 'hourglass' | 'copy' | 'edit'
  | 'collapse' | 'expand' | 'branch' | 'rename' | 'reset' | 'folder' | 'space'
  | 'cookies' | 'settings' | 'icons' | 'ungroup' | 'peek' | 'image' | 'download' | 'save'
  | 'cut' | 'paste' | 'select' | 'back' | 'forward' | 'inspect' | 'extension'
  | 'profile' | 'close' | 'add' | 'search' | 'folderPlus' | 'spacePlus' | 'folderMinus' | 'spaceMinus'
  | 'history' | 'privacy' | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'pip' | 'sidebar' | 'world'
  | 'import' | 'help' | 'shortcuts' | 'welcome' | 'info' | 'view' | 'whatsnew'
  | 'print' | 'code' | 'play' | 'pause' | 'loop' | 'controls' | 'undo' | 'redo'
  | 'delete' | 'mail' | 'emoji' | 'lookup' | 'highlight' | 'video' | 'audio' | 'spellcheck'

export type PathMenuItem =
  | { type: 'separator' }
  | {
      type: 'item'
      label: string
      icon: PathMenuIcon | null
      iconImage?: string
      profileHue?: number
      shortcut?: string
      disabled: boolean
      id: number
      check?: 'radio' | 'checkbox'
      checked?: boolean
      /** A small accent dot: something new behind this item. */
      dot?: boolean
      submenu?: PathMenuItem[]
    }

export interface AutofillMenuItem {
  id: number
  kind: 'unlock' | 'account' | 'generate' | 'contact'
  title: string
  subtitle?: string
}

/** Commands main asks the sidebar UI to perform. */
export type UiCommand =
  | {
      type: 'autofill-menu'
      request: number
      items: AutofillMenuItem[]
      selected: number
      hue: number
      vivid: number
      colorway: Colorway
      highContrast: boolean
      reduceMotion: boolean
    }
  | { type: 'autofill-menu-hide' }
  | {
      type: 'tls-error'
      host: string
      title: string
      summary: string
      codeLabel: string
      canGoBack: boolean
      canClose: boolean
      canContinueHttp: boolean
      hue: number
      vivid: number
      colorway: Colorway
      highContrast: boolean
      reduceMotion: boolean
    }
  | { type: 'tls-error-hide' }
  | {
      type: 'fullscreen-notice'
      seq: number
      host: string
      hue: number
      vivid: number
      colorway: Colorway
      highContrast: boolean
      reduceMotion: boolean
    }
  | { type: 'fullscreen-notice-hide'; immediate?: boolean }
  | { type: 'tab-cycle'; session: number; forward: string[]; back: string[]; rows: { title: string; subtitle: string; pinned: boolean; favicon: string | null }[]
      index: number; start: number; total: number; hue: number; vivid: number; colorway: Colorway; highContrast: boolean }
  | { type: 'path-menu'; request: number; items: PathMenuItem[]; x: number; y: number; label?: string;
      hue: number; vivid: number; colorway: Colorway; highContrast: boolean; reduceMotion: boolean }
  | { type: 'path-menu-dismiss' }
  /** The hover card beside a sidebar page row. `seq` changes only when it should animate in. */
  | { type: 'row-card'; seq: number; nodeId: string; title: string; url: string;
      live: boolean; hue: number; vivid: number; colorway: Colorway;
      highContrast: boolean; reduceMotion: boolean }
  | { type: 'row-card-hide' }
  | { type: 'edit-path'; pathId: string }
  | { type: 'rename-path'; pathId: string }
  | { type: 'rename-folder'; folderId: string }
  | { type: 'rename-section'; sectionId: string }
  | { type: 'pick-folder-icon'; folderId: string }
  | { type: 'rename-pin'; pinId: string }
  | { type: 'edit-pin-url'; pinId: string }
  | { type: 'edit-pin-address'; pinId: string }
  | { type: 'edit-node'; nodeId: string }
  | { type: 'toggle-fold'; nodeId: string }
  | { type: 'closed'; label: string }
  | { type: 'auto-file'; folderId: string }
  | { type: 'toast'; label: string; filingId?: string; checkpointId?: string }
  | { type: 'find-open'; text: string }
  | { type: 'find-result'; result: FindResult }
  | { type: 'workspace-history-changed' }
  | { type: 'agent-access-changed'; enabled: boolean }
  | { type: 'vault-locked' }
  | { type: 'settings-open'; section?: SettingsSection; target?: SettingsTarget }
  | { type: 'settings-hide' | 'settings-close' }
  | { type: 'welcome-open'; mode: WelcomeMode; hue: number; vivid: number; colorway: Colorway }
  | { type: 'default-browser-changed'; isDefaultBrowser: boolean }
  /** `fresh` when it wasn't in the sidebar already: it starts over instead of picking up where you were. */
  | { type: 'downloads-open'; fresh: boolean }
  | { type: 'rename-space'; spaceId: string }
  | { type: 'palette-actions' | 'palette-close' }
  | { type: 'reveal-row'; id: string; parents: string[] }
  | { type: 'activate-extension'; id: string }
  | { type: 'palette-open'; commandId?: string; hue?: number; vivid?: number; colorway?: Colorway }
  | { type: 'tip-show'; kind?: LinkHintKind; hue?: number; vivid?: number; colorway?: Colorway }
  | { type: 'link-peek'; state: LinkPeekState }
  | { type: 'pip-state'; state: FloatingVideoState }
  /** A still of the tab taken just before its video floated, shown in the tab meanwhile. */
  | { type: 'pip-snapshot'; snapshot: PipSnapshot | null }
  /** ⌘ went down or up: a link clicked now branches off the current page. */
  | { type: 'cmd-held'; held: boolean }
  /** ⇧ went down or up: a link clicked now opens in Peek. */
  | { type: 'shift-held'; held: boolean }
  /** Swipe back/forward, for the bubble: the swipe's travel (progress 1 =
   *  letting go will go) and its end (go: it went). */
  | { type: 'swipe'; phase: 'move'; dir: 'back' | 'forward'; progress: number; reduceMotion?: boolean; hue?: number; vivid?: number; colorway?: Colorway }
  | { type: 'swipe'; phase: 'end'; go: boolean }
  | {
      type: 'win-controls'
      maximized: boolean
      hue: number
      vivid: number
      colorway: Colorway
      highContrast: boolean
      reduceMotion: boolean
      animate?: boolean
    }

export interface CooperApi {
  /** Host OS platform (`'darwin'`, `'win32'`, `'linux'`, ...). */
  platform: string
  newPath(): Promise<void>
  submitPath(pathId: string, input: string, engine?: SearchEngineId): Promise<void>
  selectNode(nodeId: string): Promise<void>
  navigateNode(nodeId: string, input: string): Promise<void>
  closeNode(nodeId: string, mode: CloseMode): Promise<void>
  /** Drag and drop: under another page, or `null` for a new path placed in a container / before or after a sibling. */
  moveNode(
    nodeId: string,
    parentId: string | null,
    beforePathId?: string | null,
    opts?: { folderId?: string | null; sectionId?: string | null; beforeFolderId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  ): Promise<void>
  /** Drag and drop: put a path before another, or last when null. */
  reorderPath(pathId: string, beforePathId: string | null): Promise<void>
  placePath(
    pathId: string,
    target: { folderId: string | null; sectionId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  ): Promise<void>
  /** Folders */
  createFolder(pathId?: string, sectionId?: string | null): Promise<void>
  newPathInFolder(folderId: string): Promise<void>
  /** A new, empty path in the slot right after this one, in the same folder or Space. */
  newPathAfter(pathId: string): Promise<void>
  /** A new, empty path at the very top of the profile, outside any folder or Space. */
  newTopPath(): Promise<void>
  renameFolder(folderId: string, name: string): Promise<void>
  toggleFolder(folderId: string): Promise<void>
  movePathToFolder(
    pathId: string,
    folderId: string | null,
    before?: { kind: 'folder' | 'path'; id: string } | null
  ): Promise<void>
  reorderFolder(folderId: string, before: { kind: 'folder' | 'path'; id: string } | null): Promise<void>
  placeFolder(folderId: string, target: { sectionId: string | null; ref?: ItemRef | null; pos?: PlacePos }): Promise<void>
  moveFolder(folderId: string, spaceId: string): Promise<void>
  saveFolderDomains(folderId: string, domains: string[], moveExisting: boolean): Promise<string | null>
  undoFiling(id: string): Promise<void>
  undoAgentBatch(checkpointId: string): Promise<boolean>
  /** Opens the native right-click menu for a folder. */
  folderMenu(folderId: string): Promise<void>
  /** Sidebar Spaces (sections) */
  createSection(initial?: { pathId?: string; folderId?: string; spaceId?: string; stay?: boolean }): Promise<void>
  listSections(): Promise<SectionSummary[]>
  newPathInSection(sectionId: string): Promise<void>
  renameSection(sectionId: string, name: string): Promise<void>
  setSectionIcon(sectionId: string, icon: string): Promise<void>
  setFolderIcon(folderId: string, icon: string): Promise<void>
  toggleSection(sectionId: string): Promise<void>
  placeSection(sectionId: string, ref: ItemRef | null, pos?: PlacePos): Promise<void>
  moveSection(sectionId: string, spaceId: string): Promise<void>
  ungroupSection(sectionId: string): Promise<void>
  deleteSection(sectionId: string): Promise<void>
  /** Reverses the last delete, ungroup or move of a sidebar Space; false when it no longer can. */
  undoSection(sectionId: string): Promise<boolean>
  /** Opens the native right-click menu for a sidebar Space. */
  sectionMenu(sectionId: string): Promise<void>
  /** Pinned favorite tabs at the top of the sidebar. */
  pinNode(nodeId: string, opts?: { removePath?: boolean; beforePinId?: string | null }): Promise<void>
  pinUrl(url: string, opts?: { title?: string; favicon?: string | null; beforePinId?: string | null }): Promise<void>
  selectPin(pinId: string): Promise<void>
  resetPin(pinId: string): Promise<void>
  setPinUrl(pinId: string, input: string): Promise<void>
  /** Loads an address in the pin without changing the home it resets to. */
  navigatePin(pinId: string, input: string): Promise<void>
  renamePin(pinId: string, title: string): Promise<void>
  reloadPin(pinId: string): Promise<void>
  hoverPin(pinId: string | null): Promise<void>
  unloadPin(pinId: string): Promise<void>
  toggleMutePin(pinId: string): Promise<void>
  /** Unpin; as a path by default, optionally dropped at a spot in the list or under a page. */
  unpin(pinId: string, asPath?: boolean, place?: UnpinPlace): Promise<void>
  reorderPin(pinId: string, beforePinId: string | null): Promise<void>
  movePin(pinId: string, spaceId: string): Promise<void>
  pinMenu(pinId: string): Promise<void>
  /** Middle-click: unload the page (goes to the path's top page if it is on screen). */
  hoverPage(nodeId: string | null): Promise<void>
  unloadNode(nodeId: string): Promise<void>
  closePath(pathId: string): Promise<void>
  closeSelection(rowIds: string[]): Promise<void>
  renamePath(pathId: string, title: string): Promise<void>
  togglePath(pathId: string): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  reload(): Promise<void>
  reloadNode(nodeId: string): Promise<void>
  toggleMute(nodeId: string): Promise<void>
  undoClose(): Promise<void>
  toggleSidebar(): Promise<void>
  switchSpace(spaceId: string): Promise<void>
  createSpace(stay?: boolean): Promise<void>
  renameSpace(spaceId: string, name: string): Promise<void>
  /** Opens the native right-click menu for a space. */
  spaceMenu(spaceId: string): Promise<void>
  /** Opens the native right-click menu for a page row in a path. */
  choosePathMenu(request: number, id?: number): void
  chooseAutofill(request: number, id?: number): void
  tlsErrorAction(action: 'back' | 'close' | 'retry' | 'continue-http'): void
  nodeMenu(nodeId: string, opts: { open: boolean }): Promise<void>
  /** Opens the native right-click menu for multiple selected paths. */
  selectionMenu(rowIds: string[]): Promise<void>
  /** Opens the native right-click menu for an empty path row, downloads row, or paths list background. */
  pathMenu(target: { kind: 'empty'; pathId: string } | { kind: 'downloads' } | { kind: 'settings' } | { kind: 'list' }): Promise<void>
  /** Opens the right-click menu for an extension row in the sidebar popover. */
  extensionMenu(extensionId: string, partition?: string): Promise<void>
  /** Lets Cooper's own UI load extension icons, which web pages can't. */
  extensionIconKey(): Promise<string>
  /** Opens the Windows top-left application menu anchored below its trigger button. */
  appMenu(anchor?: { x: number; y: number }): Promise<void>
  movePath(pathId: string, spaceId: string): Promise<void>
  setSpaceIsolated(spaceId: string, isolated: boolean): Promise<void>
  /** Sets a profile's color. Hue wraps round the wheel; vivid is clamped to its range. */
  setSpaceColor(spaceId: string, hue: number, vivid: number): Promise<void>
  /** Asks to confirm, then deletes the space and its paths. */
  deleteSpace(spaceId: string): Promise<void>
  reportFolded(ids: string[]): Promise<void>
  paletteTask(task: import('./palette').PaletteTask): Promise<string | undefined>
  paletteContext(): Promise<{
    fullscreen: boolean
    folded: string[]
    extensions: Pick<ExtensionInfo, 'id' | 'name' | 'icon'>[]
  }>
  openPalette(): Promise<void>
  cyclePointer(session: number, action: 'hover' | 'select' | 'cancel' | 'step', value: number): void
  closePalette(): Promise<void>
  search(query: string): Promise<SearchHit[]>
  suggest(query: string): Promise<Suggestions>
  /** Opens a search result; `newPath` opens its page as a fresh path. */
  openResult(nodeId: string, newPath: boolean): Promise<void>
  /** Opens typed text (address or search) as a new path. */
  openInput(input: string, engine?: SearchEngineId): Promise<void>

  // find in page
  find(text: string, opts: { forward: boolean; newSearch: boolean }): Promise<void>
  closeFind(): Promise<void>
  openFind(): Promise<void>
  /** 1 = in, -1 = out, 0 = actual size, for the current site. */
  zoom(dir: 1 | -1 | 0): Promise<void>

  // downloads
  openDownload(id: string): Promise<void>
  revealDownload(id: string): Promise<void>
  clearDownload(id: string): Promise<void>
  clearAllDownloads(): Promise<void>
  openDownloadsFolder(): Promise<void>
  /** The full downloads page, over the page. */
  openDownloads(): Promise<void>
  closeDownloads(): Promise<void>

  // settings
  workspaceHistory(profileId: string, action: 'list' | 'save' | 'restore' | 'undo' | 'delete', id?: string): Promise<CheckpointSummary[]>
  agentSessions(): Promise<AgentSessionSummary[]>
  agentActivity(): Promise<AgentActivitySummary[]>
  agentProviders(): Promise<AgentProviderStatus[]>
  agentConnect(id: AgentProviderId, connect: boolean): Promise<AgentProviderStatus>
  agentPreview(action: 'mcp' | 'claude' | 'codex' | 'opencode' | 'cli'): Promise<string>
  agentAccess(action: 'status' | 'enable' | 'disable' | 'cli' | 'mcp' | 'claude' | 'codex' | 'opencode' | 'skill', expected?: string): Promise<boolean>
  watchAgentTab(tabId: string | null): Promise<void>
  stopAgent(clientId?: string): Promise<void>
  getSettings(): Promise<Settings>
  updateSettings(patch: Partial<Settings>, animatePageFrame?: boolean): Promise<Settings>
  /** Clears the What's New dot: the user opened the latest notes. */
  markWhatsNewSeen(): Promise<void>
  chooseDownloadsDir(): Promise<Settings>
  openSettings(section?: SettingsSection, target?: SettingsTarget): Promise<void>
  closeSettings(): Promise<void>
  // welcome & browser import
  openWelcome(mode?: WelcomeMode): Promise<void>
  closeWelcome(markDone?: boolean): Promise<void>
  detectBrowsers(): Promise<DetectedBrowserProfile[]>
  importFromBrowser(req: ImportRequest): Promise<ImportResult>
  importFromFile(targetSpaceId?: string, source?: 'safari'): Promise<ImportResult | null>
  undoImport(batchId: string): Promise<boolean>
  /** The latest import that can still be undone, kept across restarts. */
  lastImport(): Promise<ImportRecord | null>
  /** Asks first, then undoes the latest import. */
  undoLastImport(): Promise<boolean>
  openExtensionStoreUrls(urls: string[]): Promise<void>
  /** Suspends custom app menu accelerators while recording a new keyboard shortcut. */
  setRecordingShortcut(recording: boolean): Promise<void>
  getAppInfo(): Promise<AppInfo>
  retryUpdatesWhenOnline(): Promise<void>
  checkForUpdates(): Promise<UpdateState>
  installUpdate(): Promise<void>
  getPrivacyStats(): Promise<PrivacyStats>
  updateFilters(): Promise<PrivacyStats>
  setDefaultBrowser(): Promise<DefaultBrowserResult>
  openDefaultBrowserSettings(): Promise<boolean>
  clearBrowsingData(kind: 'cache' | 'site-data', scope?: ClearDataScope): Promise<void>
  exportHistory(format: 'json' | 'html'): Promise<boolean>
  clearHistory(scope?: ClearDataScope): Promise<void>
  setSitePermission(origin: string, kind: SitePermissionKind, value: PermissionDecision | null): Promise<Settings>
  forgetSitePermissions(origin?: string): Promise<Settings>
  // passwords
  getPasswordVaultStatus(): Promise<PasswordVaultStatus>
  unlockPasswords(): Promise<SavedPasswordSummary[] | null>
  lockPasswords(): Promise<void>
  passwordActivity(): Promise<void>
  passwordPrompt(): Promise<{ origin: string; username: string; update: boolean; favicon: string | null } | null>
  passwordPromptHeight(height: number): Promise<void>
  answerPasswordPrompt(choice: 'save' | 'never' | 'cancel', username: string): Promise<void>
  changePasswordEntry(id: string, action: VaultChange): Promise<SavedPasswordSummary[]>
  passwordBackup(mode: 'backup' | 'restore', passphrase: string): Promise<string>
  revealPassword(id: string, historyIndex?: number): Promise<string | null>
  copyPassword(id: string): Promise<boolean>
  savePassword(input: SavePasswordInput): Promise<SavedPasswordSummary[]>
  deletePassword(id: string): Promise<SavedPasswordSummary[]>
  importPasswordsCsv(): Promise<{ imported: number; skipped: number } | null>
  exportPasswordsCsv(): Promise<boolean>
  generatePassword(length?: number, mode?: 'random' | 'letters' | 'phrase'): Promise<string>
  openApplePasswords(): Promise<void>
  openDataFolder(): Promise<void>

  // sidebar
  // extensions
  listExtensions(): Promise<ExtensionInfo[]>
  loadUnpackedExtension(): Promise<UnpackedExtensionResult>
  reloadExtension(id: string): Promise<UnpackedExtensionResult>
  revealExtension(id: string): Promise<void>
  removeExtension(id: string): Promise<ExtensionInfo[]>
  /** Opens the Chrome Web Store (or a specific store listing URL) in a new path. */
  openWebStore(url?: string): Promise<void>
  /** Opens one of the About page's credit links in a new path and closes settings. */
  openAboutLink(link: AboutLink): Promise<void>

  setSidebarWidth(width: number): Promise<void>
  /** A drag on the sidebar edge ended at this (unclamped) width. */
  endSidebarResize(raw: number): Promise<void>
  /** Live drag: moves only the page edge. */
  resizeLive(x: number): void
  /** The sidebar-edge hint beside the pointer at `y`, or hidden with null. */
  resizeTip(y: number | null): void
  /** Pointer is on a page row (its right edge, top and width in window coordinates), or left it. */
  rowCard(row: { nodeId: string; x: number; y: number; height: number } | null, now?: boolean): void
  /** From the hover card: the pointer entered or left it. */
  rowCardHover(over: boolean): void
  /** From the hover card: one of its buttons. */
  rowCardAct(act: 'sleep' | 'copy'): void
  peekSidebar(on: boolean): Promise<void>
  pointerInPeek(): Promise<boolean>
  /** The sidebar's color as #rrggbb, for the window behind the views. */
  setWindowColor(hex: string): Promise<void>
  /** Performs a Windows caption button action (minimize, toggle maximize, close). */
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  peekBackdrop(): Promise<PeekBackdrop | null>
  raisePeek(): Promise<void>
  /** Shows the traffic lights on the floating card as it lands, hides them as it leaves. */
  peekWindowButtons(show: boolean): Promise<void>
  // link peek (Shift+Click preview)
  closeLinkPeek(): Promise<void>
  expandLinkPeek(asNewPath?: boolean): Promise<void>
  /** The Peek shell finished a step of its animation (see LinkPeekStep). */
  linkPeekSettled(seq: number, step: LinkPeekStep): Promise<void>
  linkPeekBack(): Promise<void>
  linkPeekForward(): Promise<void>
  linkPeekReload(): Promise<void>
  linkPeekCopy(): Promise<void>
  // media player
  mediaControl(
    target: { kind: MediaSourceKind; targetId: string },
    action: MediaControlAction,
    value?: number
  ): Promise<void>
  // floating video (Picture-in-Picture)
  toggleFloatingVideo(): Promise<void>
  pipAction(
    action: 'toggle' | 'prev' | 'next' | 'mute' | 'seek' | 'return' | 'close',
    value?: number
  ): Promise<void>
  /** Start carries the press in screen coordinates, end carries velocity in px/ms. */
  pipDrag(phase: 'start' | 'move' | 'end' | 'cancel', x?: number, y?: number): void
  ready(): Promise<Snapshot>
  onSidebarState(cb: (update: import('./sidebar-state').SidebarUpdate) => void): () => void
  onState(cb: (s: Snapshot) => void): () => void
  onCommand(cb: (c: UiCommand) => void): () => void
}
