import { extname } from 'node:path'

// Unicode BiDi control characters used for filename extension spoofing (e.g. U+202E RLO).
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g
const CONTROL_CHARS = /[\x00-\x1F\x7F]/g
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i
const MAX_FILENAME_LEN = 200

/**
 * Extensions capable of executing code or installing software when opened on
 * macOS, Windows, or Linux.
 */
const DANGEROUS_EXTENSIONS = new Set([
  '.action',
  '.apk',
  '.app',
  '.appimage',
  '.appinstaller',
  '.applescript',
  '.application',
  '.appref-ms',
  '.bash',
  '.bat',
  '.chm',
  '.cmd',
  '.com',
  '.command',
  '.cpl',
  '.csh',
  '.deb',
  '.desktop',
  '.diagcab',
  '.dmg',
  '.docm',
  '.elf',
  '.exe',
  '.fileloc',
  '.hta',
  '.img',
  '.inetloc',
  '.inf',
  '.iso',
  '.jar',
  '.jnlp',
  '.js',
  '.jse',
  '.ksh',
  '.library-ms',
  '.lnk',
  '.mobileconfig',
  '.mpkg',
  '.msc',
  '.msi',
  '.msix',
  '.msixbundle',
  '.msp',
  '.pif',
  '.pkg',
  '.pl',
  '.prefpane',
  '.ps1',
  '.psm1',
  '.py',
  '.pyw',
  '.rb',
  '.reg',
  '.rpm',
  '.run',
  '.scf',
  '.scpt',
  '.scptd',
  '.scr',
  '.sct',
  '.search-ms',
  '.settingcontent-ms',
  '.sh',
  '.terminal',
  '.tool',
  '.url',
  '.vb',
  '.vbe',
  '.vbs',
  '.vhd',
  '.vhdx',
  '.webloc',
  '.workflow',
  '.ws',
  '.wsc',
  '.wsf',
  '.wsh',
  '.xip',
  '.xll',
  '.xlsm',
  '.zsh'
])

/**
 * Sanitizes a download filename against BiDi RLO extension spoofing, path traversal,
 * hidden dotfiles, control characters, trailing dots/spaces, and Windows device names.
 */
export function sanitizeDownloadFilename(raw: string): string {
  const leaf = String(raw ?? '')
    .replace(BIDI_CONTROLS, '')
    .replace(CONTROL_CHARS, '')
    .split(/[\\/]+/)
    .filter(Boolean)
    .pop() ?? ''

  // Strip leading dots (hidden dotfiles / relative segments) and trailing dots/spaces (Windows tricks).
  let name = leaf.trim().replace(/^\.+/, '').replace(/[. ]+$/, '').trim()

  if (!name) return 'download'
  if (WINDOWS_RESERVED.test(name)) name = `_${name}`

  if (name.length > MAX_FILENAME_LEN) {
    const ext = extname(name)
    const keepExt = ext.length > 0 && ext.length <= 20 ? ext : ''
    const stem = name.slice(0, MAX_FILENAME_LEN - keepExt.length).replace(/[. ]+$/, '')
    name = (stem || 'download') + keepExt
  }

  return name
}

/** True when a sanitized filename has an executable, installer, or script extension. */
export function isDangerousDownload(filename: string): boolean {
  const safe = sanitizeDownloadFilename(filename)
  const ext = extname(safe).toLowerCase()
  return Boolean(ext) && DANGEROUS_EXTENSIONS.has(ext)
}

/**
 * Tracks automatic (non-user-menu) downloads per origin (or per WebContents when
 * origin is unavailable) to stop drive-by download flooding across popups too.
 * Allows up to `limit` automatic downloads per `windowMs`; further downloads
 * require explicit user confirmation.
 */
export class DownloadBurstGuard {
  private recentObj = new WeakMap<object, number[]>()
  private approvedObj = new WeakMap<object, number>()
  private recentStr = new Map<string, number[]>()
  private approvedStr = new Map<string, number>()

  constructor(
    private readonly limit = 2,
    private readonly windowMs = 10_000,
    private readonly approvalTtlMs = 60_000
  ) {}

  /** Returns `'allow'` or `'prompt'` for a new automatic download from `key`. */
  check(key: string | object, now = Date.now()): 'allow' | 'prompt' {
    if (typeof key === 'string') {
      const approvedUntil = this.approvedStr.get(key) ?? 0
      if (now < approvedUntil) return 'allow'
      if (approvedUntil > 0) this.approvedStr.delete(key)
      if (this.recentStr.size > 512) this.recentStr.clear()
      const list = (this.recentStr.get(key) ?? []).filter((ts) => now - ts < this.windowMs)
      list.push(now)
      this.recentStr.set(key, list)
      return list.length <= this.limit ? 'allow' : 'prompt'
    }

    const approvedUntil = this.approvedObj.get(key) ?? 0
    if (now < approvedUntil) return 'allow'

    const list = (this.recentObj.get(key) ?? []).filter((ts) => now - ts < this.windowMs)
    list.push(now)
    this.recentObj.set(key, list)
    return list.length <= this.limit ? 'allow' : 'prompt'
  }

  /** Grants temporary multi-download approval for `key` after user confirmation. */
  approve(key: string | object, now = Date.now()): void {
    if (typeof key === 'string') {
      if (this.approvedStr.size > 512) this.approvedStr.clear()
      this.approvedStr.set(key, now + this.approvalTtlMs)
      this.recentStr.delete(key)
      return
    }
    this.approvedObj.set(key, now + this.approvalTtlMs)
    this.recentObj.delete(key)
  }
}
