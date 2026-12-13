import { describe, expect, it } from 'vitest'
import {
  analyzePasswordHealth,
  formatPasswordsCsv,
  generateStrongPassword,
  isWeakPassword,
  matchesSiteForAutofill,
  normalizeCredentialOrigin,
  parsePasswordsCsv
} from './passwords-logic'

describe('normalizeCredentialOrigin', () => {
  it('normalizes full URLs and bare domains', () => {
    expect(normalizeCredentialOrigin('https://Login.Example.com/auth?next=/')).toEqual({
      origin: 'https://login.example.com',
      host: 'login.example.com'
    })
    expect(normalizeCredentialOrigin('github.com')).toEqual({
      origin: 'https://github.com',
      host: 'github.com'
    })
    expect(normalizeCredentialOrigin('javascript:alert(1)')).toBeNull()
    expect(normalizeCredentialOrigin('')).toBeNull()
  })
})

describe('matchesSiteForAutofill', () => {
  it('requires exact HTTPS origins unless explicitly linked', () => {
    const site = 'https://example.com'
    expect(matchesSiteForAutofill(site, site)).toBe(true)
    for (const other of ['http://example.com', 'https://example.com:8080', 'https://app.example.com']) {
      expect(matchesSiteForAutofill(site, other)).toBe(false)
    }
    expect(matchesSiteForAutofill(site, 'https://app.example.com', ['https://app.example.com'])).toBe(true)
  })
})

describe('generateStrongPassword & isWeakPassword', () => {
  it('generates strong passwords of the requested length with mixed character classes', () => {
    const pw = generateStrongPassword(22)
    expect(pw).toHaveLength(22)
    expect(isWeakPassword(pw)).toBe(false)
    expect(/[a-z]/.test(pw)).toBe(true)
    expect(/[A-Z]/.test(pw)).toBe(true)
    expect(/\d/.test(pw)).toBe(true)
    expect(/[^a-zA-Z0-9]/.test(pw)).toBe(true)
  })

  it('flags short, common, or single-class passwords as weak', () => {
    expect(isWeakPassword('short1A!')).toBe(true)
    expect(isWeakPassword('password123')).toBe(true)
    expect(isWeakPassword('alllowercasepassword')).toBe(true)
    expect(isWeakPassword('CorrectHorse99!')).toBe(false)
  })

  it('detects weak and reused passwords across accounts', () => {
    const { weakIds, reusedIds } = analyzePasswordHealth([
      { id: '1', password: 'StrongUniquePassword9!' },
      { id: '2', password: 'SharedStrongPassword8!' },
      { id: '3', password: 'SharedStrongPassword8!' },
      { id: '4', password: 'password123' }
    ])
    expect([...weakIds]).toEqual(['4'])
    expect([...reusedIds].sort()).toEqual(['2', '3'])
  })
})

describe('CSV import & export', () => {
  it('round-trips CSV with commas, quotes, and Safari/Chrome headers', () => {
    const csv = formatPasswordsCsv([
      {
        host: 'example.com',
        url: 'https://example.com',
        username: 'alex@example.com',
        password: 'p"w,123!Strong',
        notes: 'Work, main'
      }
    ])
    const parsed = parsePasswordsCsv(csv)
    expect(parsed).toEqual([
      {
        url: 'https://example.com',
        username: 'alex@example.com',
        password: 'p"w,123!Strong',
        notes: 'Work, main'
      }
    ])
  })

  it('parses Bitwarden-style login_uri/login_username/login_password columns', () => {
    const csv = 'name,login_uri,login_username,login_password,notes\nGitHub,https://github.com,octocat,S3cur3P@ss!,dev\n'
    expect(parsePasswordsCsv(csv)).toEqual([
      { url: 'https://github.com', username: 'octocat', password: 'S3cur3P@ss!', notes: 'dev' }
    ])
  })
})
