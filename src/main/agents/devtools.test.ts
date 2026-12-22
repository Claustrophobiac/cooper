import { describe, expect, it } from 'vitest'
import { parseAgentRequest } from '../../shared/agent-protocol'
import {
  extractSafeContentType,
  formatConsoleEntry,
  originOfHttpUrl,
  resolveViewport,
  sanitizeNetworkUrl
} from './devtools'
import { AgentCoordinator } from './sessions'

describe('Phase 10 developer tool protocol and filters', () => {
  it('validates browser.console, browser.network, browser.viewport and authenticated browser.open', () => {
    expect(parseAgentRequest({ command: 'browser.open', url: 'https://app.example.com', authenticated: true })).toEqual({
      command: 'browser.open',
      url: 'https://app.example.com',
      authenticated: true
    })
    expect(parseAgentRequest({ command: 'browser.console', tabId: 'tab_1', level: 'error', limit: 20, clear: true })).not.toBeNull()
    expect(parseAgentRequest({ command: 'browser.network', tabId: 'tab_1', status: 'error', resourceType: 'xhr', limit: 50 })).not.toBeNull()
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1', preset: 'mobile' })).not.toBeNull()
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1', width: 414, height: 896, mobile: true })).not.toBeNull()

    // Rejects invalid combinations and bounds
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1' })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1', preset: 'mobile', width: 390, height: 844 })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1', width: 100, height: 800 })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.viewport', tabId: 'tab_1', width: 390 })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.console', tabId: 'tab_1', limit: 0 })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.console', tabId: 'tab_1', level: 'fatal' })).toBeNull()
    expect(parseAgentRequest({ command: 'browser.network', tabId: 'tab_1', status: '200' })).toBeNull()
  })

  it('redacts sensitive query parameters, fragments and credentials from network URLs', () => {
    const cleaned = sanitizeNetworkUrl(
      'https://alice:hunter2@api.example.com/v1/items?page=2&token=secret123&api_key=k99&sort=asc&custom_secret=xyz#frag'
    )
    expect(cleaned).not.toContain('alice')
    expect(cleaned).not.toContain('hunter2')
    expect(cleaned).not.toContain('secret123')
    expect(cleaned).not.toContain('k99')
    expect(cleaned).not.toContain('xyz')
    expect(cleaned).not.toContain('#frag')
    expect(cleaned).toContain('page=2')
    expect(cleaned).toContain('sort=asc')
    expect(cleaned).toContain('token=%5Bredacted%5D')
    expect(sanitizeNetworkUrl('file:///etc/passwd')).toBe('')
  })

  it('extracts only content-type from response headers and ignores cookies/auth', () => {
    expect(
      extractSafeContentType({
        'Set-Cookie': ['sid=secret'],
        Authorization: ['Bearer secret'],
        'Content-Type': ['application/json; charset=utf-8']
      })
    ).toBe('application/json')
    expect(extractSafeContentType({ 'Set-Cookie': ['sid=secret'] })).toBeUndefined()
  })

  it('formats console entries, resolves viewport presets, and tracks per-origin approvals', () => {
    const entry = formatConsoleEntry('error', 'Boom\x00line', 'http://localhost:3000/app.js?token=abc', 42, 1000)
    expect(entry).toEqual({
      timestamp: 1000,
      level: 'error',
      message: 'Boom line',
      source: 'http://localhost:3000/app.js?token=%5Bredacted%5D',
      line: 42
    })
    expect(resolveViewport({ preset: 'mobile' })).toEqual({ width: 390, height: 844, mobile: true })
    expect(resolveViewport({ preset: 'tablet' })).toEqual({ width: 768, height: 1024, mobile: true })
    expect(resolveViewport({ width: 1024, height: 700 })).toEqual({ width: 1024, height: 700, mobile: false })
    expect(originOfHttpUrl('http://127.0.0.1:3000/a/b')).toBe('http://127.0.0.1:3000')
    expect(originOfHttpUrl('file:///tmp/a')).toBeNull()

    const coord = new AgentCoordinator()
    coord.touch({ id: 'c1', name: 'Codex' })
    expect(coord.isOriginApproved('c1', 'p1', 'https://github.com')).toBe(false)
    expect(coord.hasAnyOriginApproved('c1')).toBe(false)
    coord.approveOrigin('c1', 'p1', 'https://github.com')
    expect(coord.isOriginApproved('c1', 'p1', 'https://github.com')).toBe(true)
    expect(coord.hasAnyOriginApproved('c1')).toBe(true)
    expect(coord.isProfileApproved('c1', 'p1')).toBe(false)
    expect(coord.isOriginApproved('c1', 'p1', 'https://mail.google.com')).toBe(false)
    expect(coord.isOriginApproved('c1', 'p2', 'https://github.com')).toBe(false)
    coord.revokeClient('c1')
    expect(coord.isOriginApproved('c1', 'p1', 'https://github.com')).toBe(false)
    expect(coord.hasAnyOriginApproved('c1')).toBe(false)
  })
})
