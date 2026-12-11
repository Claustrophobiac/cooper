import { randomInt } from 'node:crypto'
import { registrableDomain } from './privacy-rules'

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!@#$%^&*-_+='
const ALL_CHARS = LOWER + UPPER + DIGITS + SYMBOLS

const COMMON_WEAK = new Set([
  'password',
  'password1',
  'password123',
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty',
  'qwerty123',
  'letmein',
  'welcome',
  'admin',
  'admin123',
  'iloveyou',
  'abc123',
  'monkey',
  'dragon'
])

/** Normalizes a URL or domain string into `{ origin, host }` suitable for storing a login. */
export function normalizeCredentialOrigin(rawUrl: string): { origin: string; host: string } | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase()
    if (!host) return null
    return { origin: u.origin, host }
  } catch {
    return null
  }
}

/**
 * True when a saved credential's host should be offered on `pageHost`.
 * Matches exact host or same registrable domain (e.g. `accounts.example.com` and `app.example.com`).
 */
export function matchesSiteForAutofill(savedHost: string, pageHost: string): boolean {
  const a = savedHost.trim().toLowerCase()
  const b = pageHost.trim().toLowerCase()
  if (!a || !b) return false
  if (a === b) return true
  const regA = registrableDomain(a)
  const regB = registrableDomain(b)
  return Boolean(regA && regA === regB)
}

/** Generates a cryptographically random strong password with guaranteed character variety. */
export function generateStrongPassword(length = 20): string {
  const len = Math.max(12, Math.min(64, Math.round(length)))
  const chars: string[] = [
    LOWER[randomInt(LOWER.length)],
    UPPER[randomInt(UPPER.length)],
    DIGITS[randomInt(DIGITS.length)],
    SYMBOLS[randomInt(SYMBOLS.length)]
  ]
  while (chars.length < len) {
    chars.push(ALL_CHARS[randomInt(ALL_CHARS.length)])
  }
  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Simple local heuristic flagging weak passwords (< 10 chars, common words, or low character variety). */
export function isWeakPassword(password: string): boolean {
  if (!password || password.length < 10) return true
  if (COMMON_WEAK.has(password.toLowerCase())) return true
  let classes = 0
  if (/[a-z]/.test(password)) classes++
  if (/[A-Z]/.test(password)) classes++
  if (/\d/.test(password)) classes++
  if (/[^a-zA-Z0-9]/.test(password)) classes++
  return classes < 2 || (password.length < 12 && classes < 3)
}

/** Returns IDs of entries whose password is weak or reused across 2+ distinct sites/accounts. */
export function analyzePasswordHealth(
  entries: readonly { id: string; password: string }[]
): { weakIds: Set<string>; reusedIds: Set<string> } {
  const weakIds = new Set<string>()
  const byPassword = new Map<string, string[]>()
  for (const e of entries) {
    if (isWeakPassword(e.password)) weakIds.add(e.id)
    if (e.password) {
      const list = byPassword.get(e.password) ?? []
      list.push(e.id)
      byPassword.set(e.password, list)
    }
  }
  const reusedIds = new Set<string>()
  for (const ids of byPassword.values()) {
    if (ids.length > 1) {
      for (const id of ids) reusedIds.add(id)
    }
  }
  return { weakIds, reusedIds }
}

/** Parses RFC 4180 CSV rows, handling quoted fields, embedded commas, and newlines. */
function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else {
      field += ch
    }
  }
  row.push(field)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

export interface ImportedPasswordEntry {
  url: string
  username: string
  password: string
  notes: string
}

/** Parses Chrome, Safari, Arc, 1Password, or Bitwarden password export CSVs. */
export function parsePasswordsCsv(csvText: string): ImportedPasswordEntry[] {
  const rows = parseCsvRows(csvText)
  if (rows.length < 2) return []
  const headers = rows[0].map((h) => h.trim().toLowerCase())
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h))

  const urlIdx = col('url', 'website', 'login_uri', 'origin')
  const userIdx = col('username', 'login_username', 'user', 'email')
  const passIdx = col('password', 'login_password')
  const noteIdx = col('note', 'notes', 'extra', 'comment')

  if (urlIdx < 0 || passIdx < 0) return []

  const out: ImportedPasswordEntry[] = []
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const url = (r[urlIdx] ?? '').trim()
    const username = userIdx >= 0 ? (r[userIdx] ?? '').trim() : ''
    const password = r[passIdx] ?? ''
    const notes = noteIdx >= 0 ? (r[noteIdx] ?? '').trim() : ''
    if (!url || !password) continue
    out.push({ url, username, password, notes })
  }
  return out
}

function csvCell(v: string): string {
  if (/[",\r\n]/.test(v)) return `"${v.replaceAll('"', '""')}"`
  return v
}

/** Formats saved passwords in Chrome/Safari-compatible CSV (`name,url,username,password,note`). */
export function formatPasswordsCsv(
  entries: readonly { host: string; url: string; username: string; password: string; notes: string }[]
): string {
  const lines = ['name,url,username,password,note']
  for (const e of entries) {
    lines.push([e.host, e.url, e.username, e.password, e.notes].map(csvCell).join(','))
  }
  return lines.join('\n') + '\n'
}
