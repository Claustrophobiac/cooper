export type ShortcutGroupId = 'trails' | 'navigation' | 'view'

export interface ShortcutDef {
  id: ShortcutId
  group: ShortcutGroupId
  label: string
  /** Default Electron accelerator, e.g. "CmdOrCtrl+T". */
  defaultAccelerator: string
}

export type ShortcutId =
  | 'newTrail'
  | 'newFolder'
  | 'newSpace'
  | 'searchTrails'
  | 'openLocation'
  | 'closePage'
  | 'closeBranch'
  | 'reopenClosed'
  | 'back'
  | 'forward'
  | 'reload'
  | 'find'
  | 'findNext'
  | 'findPrev'
  | 'toggleSidebar'
  | 'toggleFloatingVideo'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'downloads'
  | 'settings'
  | 'newProfile'
  | 'devTools'
  | 'sidebarDevTools'

export const SHORTCUT_GROUPS_META: { id: ShortcutGroupId; title: string }[] = [
  { id: 'trails', title: 'Trails, folders & spaces' },
  { id: 'navigation', title: 'Navigation' },
  { id: 'view', title: 'View & profiles' }
]

export const SHORTCUT_DEFS: ShortcutDef[] = [
  { id: 'newTrail', group: 'trails', label: 'New trail', defaultAccelerator: 'CmdOrCtrl+T' },
  { id: 'newFolder', group: 'trails', label: 'New folder', defaultAccelerator: 'Shift+CmdOrCtrl+N' },
  { id: 'newSpace', group: 'trails', label: 'New space', defaultAccelerator: 'Alt+Shift+CmdOrCtrl+N' },
  { id: 'searchTrails', group: 'trails', label: 'Search trails', defaultAccelerator: 'CmdOrCtrl+K' },
  { id: 'openLocation', group: 'trails', label: 'Edit address in place', defaultAccelerator: 'CmdOrCtrl+L' },
  { id: 'closePage', group: 'trails', label: 'Close page', defaultAccelerator: 'CmdOrCtrl+W' },
  { id: 'closeBranch', group: 'trails', label: 'Close branch', defaultAccelerator: 'Alt+CmdOrCtrl+W' },
  { id: 'reopenClosed', group: 'trails', label: 'Reopen closed page or trail', defaultAccelerator: 'Shift+CmdOrCtrl+T' },

  { id: 'back', group: 'navigation', label: 'Back', defaultAccelerator: 'CmdOrCtrl+[' },
  { id: 'forward', group: 'navigation', label: 'Forward', defaultAccelerator: 'CmdOrCtrl+]' },
  { id: 'reload', group: 'navigation', label: 'Reload page', defaultAccelerator: 'CmdOrCtrl+R' },
  { id: 'find', group: 'navigation', label: 'Find in page', defaultAccelerator: 'CmdOrCtrl+F' },
  { id: 'findNext', group: 'navigation', label: 'Find next', defaultAccelerator: 'CmdOrCtrl+G' },
  { id: 'findPrev', group: 'navigation', label: 'Find previous', defaultAccelerator: 'Shift+CmdOrCtrl+G' },

  { id: 'toggleSidebar', group: 'view', label: 'Toggle sidebar', defaultAccelerator: 'CmdOrCtrl+S' },
  { id: 'toggleFloatingVideo', group: 'view', label: 'Floating video', defaultAccelerator: 'Shift+CmdOrCtrl+P' },
  { id: 'zoomIn', group: 'view', label: 'Zoom in', defaultAccelerator: 'CmdOrCtrl+Plus' },
  { id: 'zoomOut', group: 'view', label: 'Zoom out', defaultAccelerator: 'CmdOrCtrl+-' },
  { id: 'zoomReset', group: 'view', label: 'Actual size', defaultAccelerator: 'CmdOrCtrl+0' },
  { id: 'downloads', group: 'view', label: 'Downloads', defaultAccelerator: 'Alt+CmdOrCtrl+L' },
  { id: 'settings', group: 'view', label: 'Settings', defaultAccelerator: 'CmdOrCtrl+,' },
  { id: 'newProfile', group: 'view', label: 'New profile', defaultAccelerator: 'Ctrl+CmdOrCtrl+N' },
  { id: 'devTools', group: 'view', label: 'Developer Tools', defaultAccelerator: 'Alt+CmdOrCtrl+I' },
  { id: 'sidebarDevTools', group: 'view', label: 'Sidebar Developer Tools', defaultAccelerator: 'Alt+Shift+CmdOrCtrl+I' }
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

const KEY_DISPLAY: Record<string, string> = {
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

const MOD_DISPLAY: Record<CanonicalMod, string> = {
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

/** Returns the effective Electron accelerator for an action (`''` when explicitly unbound). */
export function resolveShortcut(id: ShortcutId, overrides?: ShortcutOverrides): string {
  if (overrides && id in overrides) {
    const v = overrides[id]
    if (v === '') return ''
    if (typeof v === 'string') {
      const norm = normalizeAccelerator(v)
      if (norm !== null) return norm
    }
  }
  return SHORTCUT_BY_ID[id].defaultAccelerator
}

/** Formats an Electron accelerator for macOS display (e.g. "Alt+Shift+CmdOrCtrl+N" -> "⌥⇧⌘N"). */
export function formatAccelerator(accel: string): string {
  if (!accel) return 'Not set'
  const norm = normalizeAccelerator(accel)
  if (!norm) return 'Not set'
  const parts = norm.split('+')
  const key = parts.pop()!
  const modStr = parts.map((m) => MOD_DISPLAY[m as CanonicalMod] ?? m).join('')
  const keyStr = KEY_DISPLAY[key] ?? key
  return modStr + keyStr
}

/** Formats a shortcut action's effective binding for tooltips/labels; returns `''` when unbound. */
export function shortcutHint(id: ShortcutId, overrides?: ShortcutOverrides): string {
  const accel = resolveShortcut(id, overrides)
  return accel ? formatAccelerator(accel) : ''
}

/** Converts a DOM KeyboardEvent to a canonical Electron accelerator, or `null` if incomplete/invalid. */
export function eventToAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string | null {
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
  // Pressing Shift + '=' (i.e. '+') with Cmd/Ctrl is naturally Zoom In ("CmdOrCtrl+Plus").
  const mods: CanonicalMod[] = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (key === '=' && e.shiftKey && !e.altKey && !e.ctrlKey && e.metaKey) {
    key = 'Plus'
  } else if (e.shiftKey) {
    mods.push('Shift')
  }
  if (e.metaKey) mods.push('CmdOrCtrl')

  const hasPrimaryMod = mods.includes('CmdOrCtrl') || mods.includes('Ctrl') || mods.includes('Alt')
  if (!hasPrimaryMod && !isFunctionKey(key)) return null

  return [...mods, key].join('+')
}

/** Formats currently held modifier keys during recording (e.g. "⌥⌘"). */
export function formatHeldModifiers(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string {
  let out = ''
  if (e.ctrlKey) out += '⌃'
  if (e.altKey) out += '⌥'
  if (e.shiftKey) out += '⇧'
  if (e.metaKey) out += '⌘'
  return out
}

/** Sanitizes a persisted shortcuts map, dropping unknown IDs, invalid values, and redundant defaults. */
export function normalizeShortcuts(raw: unknown): ShortcutOverrides {
  if (!raw || typeof raw !== 'object') return {}
  const out: ShortcutOverrides = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in SHORTCUT_BY_ID) || typeof v !== 'string') continue
    const id = k as ShortcutId
    const norm = normalizeAccelerator(v)
    if (norm === null) continue
    if (norm === SHORTCUT_BY_ID[id].defaultAccelerator) continue
    out[id] = norm
  }
  return out
}
