/**
 * Platform detection and OS-appropriate UI labels shared between main, preload, and renderer.
 */

export function currentPlatform(): string {
  if (typeof window !== 'undefined') {
    const p = (window as { cooper?: { platform?: string } }).cooper?.platform
    if (p) return p
  }
  if (typeof process !== 'undefined' && process.platform) return process.platform
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
    if (/Mac|iPhone|iPad/i.test(ua)) return 'darwin'
    if (/Win/i.test(ua)) return 'win32'
    if (/Linux/i.test(ua)) return 'linux'
  }
  return 'darwin'
}

export function isMac(platform = currentPlatform()): boolean {
  return platform === 'darwin'
}

export function isWin(platform = currentPlatform()): boolean {
  return platform === 'win32'
}

export function isLinux(platform = currentPlatform()): boolean {
  return platform === 'linux'
}

/** True when the OS primary shortcut modifier is held (⌘ on macOS, Ctrl on Windows/Linux). */
export function hasPrimaryMod(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>,
  platform = currentPlatform()
): boolean {
  return isMac(platform) ? e.metaKey : e.ctrlKey
}

export function primaryModLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⌘' : 'Ctrl'
}

export function altModLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⌥' : 'Alt'
}

export function shiftModLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⇧' : 'Shift'
}

export function ctrlModLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⌃' : 'Ctrl'
}

export function fileManagerName(platform = currentPlatform()): string {
  if (isMac(platform)) return 'Finder'
  if (isWin(platform)) return 'Explorer'
  return 'File Manager'
}

export function deviceNoun(platform = currentPlatform()): string {
  if (isMac(platform)) return 'Mac'
  if (isWin(platform)) return 'PC'
  return 'computer'
}

export function systemName(platform = currentPlatform()): string {
  if (isMac(platform)) return 'Mac'
  if (isWin(platform)) return 'Windows'
  if (isLinux(platform)) return 'Linux'
  return 'system'
}

export function keychainName(platform = currentPlatform()): string {
  if (isMac(platform)) return 'your Mac’s Keychain'
  if (isWin(platform)) return 'Windows Credential protection'
  return 'your system keyring'
}

/** Formats a modifier + key combo for inline UI copy (e.g. "⌘T" on macOS, "Ctrl+T" on Windows). */
export function modCombo(key: string, platform = currentPlatform()): string {
  return isMac(platform) ? `⌘${key}` : `Ctrl+${key}`
}

/** Formats a modifier-click phrase (e.g. "⌘-click" on macOS, "Ctrl-click" on Windows). */
export function modClickLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⌘-click' : 'Ctrl-click'
}

export function altClickLabel(platform = currentPlatform()): string {
  return isMac(platform) ? '⌥-click' : 'Alt-click'
}
