import { SETTINGS_LINK_LABELS } from './settings-links'
import { currentPlatform, isMac } from './platform'

// Palette-only commands start unbound. Settings and the application menu use
// these same IDs, including when the visible label depends on the active page.
export const PALETTE_COMMANDS = {
  ...SETTINGS_LINK_LABELS,
  pinPreload: 'Preload Pinned Tabs',
  startupMode: 'On Startup', memoryMode: 'Memory Usage', defaultZoom: 'Default Page Zoom',
  downloadsClickMode: 'Downloads Button Behavior', shiftReturnEngine: 'Shift-Return Searches With',
  mailtoHandler: 'Email Links Open In', externalLinksSpaceId: 'Open Links From Other Apps In',
  cmdClickLink: 'Modified Link Clicks', sameSiteLinks: 'Links Within a Website',
  defaultCloseMode: 'Closing a Page With Children', middleClickRow: 'Middle-Click a Sidebar Row',
  sidebarWidth: 'Sidebar Width', peekSidebar: 'Peek at Hidden Sidebar',
  openNew: 'Open in New Path', branch: 'New Branch', window: 'New Window', switchSpace: 'Switch Space', folder: 'Jump to Folder',
  paths: 'Jump to Path', switchProfile: 'Switch Profile', fullscreen: 'Toggle Full Screen',
  copy: 'Copy Link', markdown: 'Copy as Markdown', duplicate: 'Duplicate Page',
  unpin: 'Unpin Page', pin: 'Pin Page', renamePin: 'Rename Pin', mute: 'Mute or Unmute Site',
  reveal: 'Reveal in Sidebar', keep: 'Toggle Keep Loaded', unload: 'Unload Page',
  detach: 'Move Branch to New Path', foldBranch: 'Expand or Collapse Branch', foldPath: 'Expand or Collapse Path',
  rename: 'Rename Path', moveSpace: 'Move Path to Space', moveFolder: 'Move Path to Folder',
  moveProfile: 'Move to Profile', remove: 'Remove Path from Container', copyPath: 'Copy All Path Links',
  unloadPath: 'Unload Path', closePath: 'Close Entire Path', duplicates: 'Review Duplicate Pages',
  clipboard: 'Open Clipboard URL', searchClipboard: 'Search Clipboard', unloadOthers: 'Unload Other Paths',
  theme: 'Change Appearance', colorway: 'Change Colorway', appIcon: 'Change App Icon', searchEngine: 'Change Search Engine',
  newPathPosition: 'New Path Position', autoFoldMode: 'Auto-Fold Paths', spaceSpacing: 'Space Spacing',
  pathIcons: 'Path Icons', roomierPaths: 'Roomier Paths', highContrastText: 'High Contrast Text',
  reduceMotion: 'Reduce Animations', askWhereToSave: 'Ask Where to Save Downloads',
  automaticUpdates: 'Automatic Updates',
  showSpaceCounts: 'Show Space Counts', pageCard: 'Page Card',
  forceDarkPages: 'Darken Web Pages', autoOpenDownloads: 'Automatically Open Downloads',
  pictureInPicture: 'Picture-in-Picture', floatingVideo: 'Open Picture-in-Picture Automatically',
  floatingVideoOverApps: 'Show Picture-in-Picture Over Other Apps',
  searchSuggestions: 'Search Suggestions', confirmQuit: 'Confirm Before Quitting',
  alwaysShowDownloadsButton: 'Always Show the Downloads Button', snappySpaces: 'Snappier Profile Switches',
  newPathInActiveFolder: 'New Paths Stay in the Active Folder', newPathInActiveSpace: 'New Paths Stay in the Active Space',
  singleOpenSpace: 'Keep Only One Space Open', shiftClickPeek: 'Shift-Click Links to Peek',
  showCmdHint: 'Show Branch Hint', restoreScroll: 'Remember Scroll Position',
  returnTakesTopSuggestion: 'Return Takes the Top Suggestion', reuseExistingPath: 'Go to a Path That Has the Page',
  doubleEscFullscreen: 'Press Esc Twice to Leave Full Screen', swipeNavigation: 'Two-Finger Swipe to Navigate',
  swipeSpaces: 'Swipe Sidebar to Switch Profiles',
  'settings:general': 'General Settings', 'settings:appearance': 'Appearance Settings',
  'settings:paths': 'Paths Settings', 'settings:browsing': 'Browsing Settings',
  'settings:profiles': 'Profiles Settings', 'settings:privacy': 'Privacy Settings',
  'settings:passwords': 'Passwords Settings', 'settings:extensions': 'Extensions Settings',
  'settings:developer': 'Agent Settings',
  'settings:shortcuts': 'Keyboard Shortcuts', 'settings:whatsnew': 'What’s New',
  'settings:about': 'About Cooper', updates: 'Check for Updates'
} as const

export type ShortcutGroupId = 'palette' | 'paths' | 'navigation' | 'view'

export interface ShortcutDef {
  id: ShortcutId
  group: ShortcutGroupId
  label: string
  /** Default Electron accelerator, e.g. "CmdOrCtrl+T". */
  defaultAccelerator: string
  /** Optional Windows/Linux default when `defaultAccelerator` combines Ctrl + CmdOrCtrl. */
  nonMacAccelerator?: string
}

export type ShortcutId =
  | keyof typeof PALETTE_COMMANDS
  | 'newPath'
  | 'newFolder'
  | 'newSpace'
  | 'searchPaths'
  | 'openLocation'
  | 'closePage'
  | 'closeBranch'
  | 'reopenClosed'
  | 'nextTab'
  | 'previousTab'
  | 'back'
  | 'forward'
  | 'reload'
  | 'hardReload'
  | 'find'
  | 'findNext'
  | 'findPrev'
  | 'toggleSidebar'
  | 'toggleFloatingVideo'
  | 'readerMode'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'downloads'
  | 'settings'
  | 'newProfile'
  | 'devTools'
  | 'sidebarDevTools'
  | 'stopAgent'

export const SHORTCUT_GROUPS_META: { id: ShortcutGroupId; title: string }[] = [
  { id: 'paths', title: 'Paths, folders & spaces' },
  { id: 'navigation', title: 'Navigation' },
  { id: 'view', title: 'View & profiles' },
  { id: 'palette', title: 'Command palette' }
]

export const SHORTCUT_DEFS: ShortcutDef[] = [
  ...Object.entries(PALETTE_COMMANDS).map(([id, label]): ShortcutDef => ({
    id: id as ShortcutId, label, group: 'palette', defaultAccelerator: ''
  })),
  { id: 'newPath', group: 'paths', label: 'New Path', defaultAccelerator: 'CmdOrCtrl+T' },
  { id: 'newFolder', group: 'paths', label: 'New folder', defaultAccelerator: 'Shift+CmdOrCtrl+N' },
  { id: 'newSpace', group: 'paths', label: 'New space', defaultAccelerator: 'Alt+Shift+CmdOrCtrl+N' },
  { id: 'searchPaths', group: 'paths', label: 'Search and commands', defaultAccelerator: 'CmdOrCtrl+K' },
  { id: 'openLocation', group: 'paths', label: 'Edit address in place', defaultAccelerator: 'CmdOrCtrl+L' },
  { id: 'closePage', group: 'paths', label: 'Close page', defaultAccelerator: 'CmdOrCtrl+W' },
  { id: 'closeBranch', group: 'paths', label: 'Close branch', defaultAccelerator: 'Alt+CmdOrCtrl+W' },
  { id: 'reopenClosed', group: 'paths', label: 'Reopen closed page or path', defaultAccelerator: 'Shift+CmdOrCtrl+T' },

  {
    id: 'nextTab', group: 'navigation', label: 'Next tab',
    defaultAccelerator: 'Ctrl+Tab', nonMacAccelerator: 'CmdOrCtrl+Tab'
  },
  {
    id: 'previousTab', group: 'navigation', label: 'Previous tab',
    defaultAccelerator: 'Ctrl+Shift+Tab', nonMacAccelerator: 'Shift+CmdOrCtrl+Tab'
  },
  { id: 'back', group: 'navigation', label: 'Back', defaultAccelerator: 'CmdOrCtrl+[' },
  { id: 'forward', group: 'navigation', label: 'Forward', defaultAccelerator: 'CmdOrCtrl+]' },
  { id: 'reload', group: 'navigation', label: 'Reload page', defaultAccelerator: 'CmdOrCtrl+R' },
  { id: 'hardReload', group: 'navigation', label: 'Hard reload (skip cache)', defaultAccelerator: 'Shift+CmdOrCtrl+R' },
  { id: 'find', group: 'navigation', label: 'Find in page', defaultAccelerator: 'CmdOrCtrl+F' },
  { id: 'findNext', group: 'navigation', label: 'Find next', defaultAccelerator: 'CmdOrCtrl+G' },
  { id: 'findPrev', group: 'navigation', label: 'Find previous', defaultAccelerator: 'Shift+CmdOrCtrl+G' },

  { id: 'toggleSidebar', group: 'view', label: 'Toggle sidebar', defaultAccelerator: 'CmdOrCtrl+S' },
  { id: 'toggleFloatingVideo', group: 'view', label: 'Floating video', defaultAccelerator: 'Shift+CmdOrCtrl+P' },
  { id: 'readerMode', group: 'view', label: 'Toggle Reader Mode', defaultAccelerator: '' },
  { id: 'zoomIn', group: 'view', label: 'Zoom in', defaultAccelerator: 'CmdOrCtrl+Plus' },
  { id: 'zoomOut', group: 'view', label: 'Zoom out', defaultAccelerator: 'CmdOrCtrl+-' },
  { id: 'zoomReset', group: 'view', label: 'Actual size', defaultAccelerator: 'CmdOrCtrl+0' },
  { id: 'downloads', group: 'view', label: 'Downloads', defaultAccelerator: 'Alt+CmdOrCtrl+L' },
  { id: 'settings', group: 'view', label: 'Settings', defaultAccelerator: 'CmdOrCtrl+,' },
  {
    id: 'newProfile',
    group: 'view',
    label: 'New profile',
    defaultAccelerator: 'Ctrl+CmdOrCtrl+N',
    nonMacAccelerator: 'Alt+CmdOrCtrl+N'
  },
  { id: 'devTools', group: 'view', label: 'Developer Tools', defaultAccelerator: 'Alt+CmdOrCtrl+I' },
  { id: 'sidebarDevTools', group: 'view', label: 'Sidebar Developer Tools', defaultAccelerator: 'Alt+Shift+CmdOrCtrl+I' },
  { id: 'stopAgent', group: 'view', label: 'Stop Agent', defaultAccelerator: 'Shift+CmdOrCtrl+.' }
]

export const SHORTCUT_BY_ID: Record<ShortcutId, ShortcutDef> = Object.fromEntries(
  SHORTCUT_DEFS.map((d) => [d.id, d])
) as Record<ShortcutId, ShortcutDef>

export type ShortcutOverrides = Partial<Record<ShortcutId, string>>

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'CmdOrCtrl'] as const
type CanonicalMod = (typeof MODIFIER_ORDER)[number]

const MOD_ALIASES: Record<string, CanonicalMod> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  cmd: 'CmdOrCtrl',
  command: 'CmdOrCtrl',
  cmdorctrl: 'CmdOrCtrl',
  commandorcontrol: 'CmdOrCtrl',
  meta: 'CmdOrCtrl',
  super: 'CmdOrCtrl'
}

const KEY_DISPLAY_MAC: Record<string, string> = {
  Plus: '+',
  Space: 'Space',
  Tab: '⇥',
  Return: '↩',
  Enter: '↩',
  Backspace: '⌫',
  Delete: '⌦',
  Escape: '⎋',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Home: '↖',
  End: '↘',
  PageUp: '⇞',
  PageDown: '⇟'
}

const KEY_DISPLAY_WIN: Record<string, string> = {
  Plus: '+',
  Space: 'Space',
  Tab: 'Tab',
  Return: 'Enter',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Del',
  Escape: 'Esc',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn'
}

const MOD_DISPLAY_MAC: Record<CanonicalMod, string> = {
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  CmdOrCtrl: '⌘'
}

const CODE_TO_KEY: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
}

const SPECIAL_KEYS = new Set([
  'Plus',
  'Space',
  'Tab',
  'Return',
  'Enter',
  'Backspace',
  'Delete',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  '[',
  ']',
  ',',
  '.',
  '/',
  '\\',
  '-',
  '=',
  ';',
  "'",
  '`'
])

function canonicalKey(raw: string): string | null {
  const k = raw.trim()
  if (!k) return null
  if (k === '+') return 'Plus'
  if (/^[a-zA-Z0-9]$/.test(k)) return k.toUpperCase()
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(k)) return k.toUpperCase()
  for (const s of SPECIAL_KEYS) {
    if (s.toLowerCase() === k.toLowerCase()) return s === 'Enter' ? 'Return' : s
  }
  return null
}

function isFunctionKey(k: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(k)
}

/**
 * Canonicalizes an Electron accelerator string (e.g. "cmd+shift+n" -> "Shift+CmdOrCtrl+N").
 * Returns `''` for empty input, or `null` if invalid.
 */
export function normalizeAccelerator(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  // Handle trailing "+" key (e.g. "CmdOrCtrl++" -> parts ["CmdOrCtrl", "Plus"])
  const safe = trimmed.replace(/\+\+$/, '+Plus')
  const parts = safe.split('+').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return ''

  const mods = new Set<CanonicalMod>()
  let key: string | null = null
  for (const p of parts) {
    const mod = MOD_ALIASES[p.toLowerCase()]
    if (mod) {
      mods.add(mod)
    } else {
      if (key !== null) return null // more than one non-modifier key
      const ck = canonicalKey(p)
      if (!ck) return null
      key = ck
    }
  }
  if (!key) return null
  const hasPrimaryMod = mods.has('CmdOrCtrl') || mods.has('Ctrl') || mods.has('Alt')
  if (!hasPrimaryMod && !isFunctionKey(key)) return null

  const orderedMods = MODIFIER_ORDER.filter((m) => mods.has(m))
  return [...orderedMods, key].join('+')
}

/** Returns the default Electron accelerator for an action on `platform`. */
export function defaultAcceleratorFor(id: ShortcutId, platform = currentPlatform()): string {
  const def = SHORTCUT_BY_ID[id]
  return !isMac(platform) && def.nonMacAccelerator ? def.nonMacAccelerator : def.defaultAccelerator
}

/** Ensures an accelerator is valid for Electron on `platform` (deduplicating Ctrl + CmdOrCtrl off macOS). */
export function toElectronAccelerator(accel: string, platform = currentPlatform()): string {
  if (!accel) return ''
  const norm = normalizeAccelerator(accel)
  if (!norm) return ''
  if (isMac(platform)) return norm
  const parts = norm.split('+')
  const key = parts.pop()!
  const mods = new Set(parts)
  if (mods.has('Ctrl') && mods.has('CmdOrCtrl')) mods.delete('Ctrl')
  const ordered = MODIFIER_ORDER.filter((m) => mods.has(m))
  return [...ordered, key].join('+')
}

/** Returns the effective Electron accelerator for an action (`''` when explicitly unbound). */
export function resolveShortcut(
  id: ShortcutId,
  overrides?: ShortcutOverrides,
  platform = currentPlatform()
): string {
  if (overrides && id in overrides) {
    const v = overrides[id]
    if (v === '') return ''
    if (typeof v === 'string') {
      const norm = toElectronAccelerator(v, platform)
      if (norm) return norm
    }
  }
  return defaultAcceleratorFor(id, platform)
}

/** Formats an Electron accelerator for display (macOS symbols on darwin, Ctrl+Alt+Shift+Key elsewhere). */
export function formatAccelerator(accel: string, platform = currentPlatform()): string {
  const keys = acceleratorKeys(accel, platform)
  return keys.length ? keys.join(isMac(platform) ? '' : '+') : 'Not set'
}

/** Return display labels before joining, so a literal plus or a named key stays intact. */
export function acceleratorKeys(accel: string, platform = currentPlatform()): string[] {
  const norm = normalizeAccelerator(accel)
  if (!norm) return []
  const parts = norm.split('+')
  const key = parts.pop()!
  if (isMac(platform)) {
    return [...parts.map((m) => MOD_DISPLAY_MAC[m as CanonicalMod] ?? m), KEY_DISPLAY_MAC[key] ?? key]
  }
  const mods: string[] = []
  if (parts.includes('Ctrl') || parts.includes('CmdOrCtrl')) mods.push('Ctrl')
  if (parts.includes('Alt')) mods.push('Alt')
  if (parts.includes('Shift')) mods.push('Shift')
  return [...mods, KEY_DISPLAY_WIN[key] ?? key]
}

/** Formats a shortcut action's effective binding for tooltips/labels; returns `''` when unbound. */
export function shortcutHint(
  id: ShortcutId,
  overrides?: ShortcutOverrides,
  platform = currentPlatform()
): string {
  const accel = resolveShortcut(id, overrides, platform)
  return accel ? formatAccelerator(accel, platform) : ''
}

/** Converts a DOM KeyboardEvent to a canonical Electron accelerator, or `null` if incomplete/invalid. */
export function eventToAccelerator(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  platform = currentPlatform()
): string | null {
  if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift' || e.key === 'CapsLock') {
    return null
  }
  let key: string | null = null
  if (/^Key([A-Z])$/.test(e.code)) key = e.code.slice(3)
  else if (/^Digit([0-9])$/.test(e.code)) key = e.code.slice(5)
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code
  else if (e.code in CODE_TO_KEY) key = CODE_TO_KEY[e.code]
  else key = canonicalKey(e.key)

  if (!key) return null
  const mac = isMac(platform)
  const primary = mac ? e.metaKey : e.ctrlKey
  const mods: CanonicalMod[] = []
  if (mac && e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  // Pressing Shift + '=' (i.e. '+') with Cmd/Ctrl is naturally Zoom In ("CmdOrCtrl+Plus").
  if (key === '=' && e.shiftKey && !e.altKey && primary && (!mac || !e.ctrlKey)) {
    key = 'Plus'
  } else if (e.shiftKey) {
    mods.push('Shift')
  }
  if (primary) mods.push('CmdOrCtrl')

  const hasPrimaryMod = mods.includes('CmdOrCtrl') || mods.includes('Ctrl') || mods.includes('Alt')
  if (!hasPrimaryMod && !isFunctionKey(key)) return null

  return [...mods, key].join('+')
}

/** Formats currently held modifier keys during recording (e.g. "⌥⌘" on macOS, "Ctrl+Alt" on Windows). */
export function formatHeldModifiers(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  platform = currentPlatform()
): string {
  if (isMac(platform)) {
    let out = ''
    if (e.ctrlKey) out += '⌃'
    if (e.altKey) out += '⌥'
    if (e.shiftKey) out += '⇧'
    if (e.metaKey) out += '⌘'
    return out
  }
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  return mods.join('+')
}

/** Sanitizes a persisted shortcuts map, dropping unknown IDs, invalid values, and redundant defaults. */
export function normalizeShortcuts(raw: unknown, platform = currentPlatform()): ShortcutOverrides {
  if (!raw || typeof raw !== 'object') return {}
  const out: ShortcutOverrides = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in SHORTCUT_BY_ID) || typeof v !== 'string') continue
    const id = k as ShortcutId
    const norm = normalizeAccelerator(v)
    if (norm === null) continue
    if (norm === defaultAcceleratorFor(id, platform)) continue
    out[id] = norm
  }
  return out
}
