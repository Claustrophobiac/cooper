import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { describe, expect, it } from 'vitest'
import { isBrowserRequest, parseAgentRequest } from '../../shared/agent-protocol'
import {
  buildFillScript,
  buildPrepareClickScript,
  buildScrollScript,
  buildSnapshotScript,
  buildWaitProbeScript,
  isAllowedAgentUrl,
  sanitizeAgentUrl
} from './browser-scripts'
import { AgentError, listenForAgents } from './server'

describe('agent browser protocol validation', () => {
  it('accepts valid browser commands and marks them as browser requests', () => {
    const valid = [
      { command: 'browser.list' },
      { command: 'browser.inspect_active' },
      { command: 'browser.open', url: 'http://localhost:3000/login?next=/app#top' },
      { command: 'browser.navigate', tabId: 'tab_a1b2c3d4e5f6', url: 'https://example.com/' },
      { command: 'browser.snapshot', tabId: 'tab_1' },
      { command: 'browser.screenshot', tabId: 'tab_1' },
      { command: 'browser.screenshot', tabId: 'tab_1', format: 'jpeg', quality: 75 },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e12' },
      { command: 'browser.click', tabId: 'tab_1', selector: 'button.primary' },
      { command: 'browser.hover', tabId: 'tab_1', ref: 'e3' },
      { command: 'browser.hover', tabId: 'tab_1', selector: '.menu-trigger' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Escape' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'a', modifiers: ['meta'] },
      { command: 'browser.fill', tabId: 'tab_1', ref: 'e2', value: 'hello world', submit: true },
      { command: 'browser.fill', tabId: 'tab_1', selector: '#email', value: '' },
      { command: 'browser.scroll', tabId: 'tab_1', direction: 'down', amount: 400 },
      { command: 'browser.scroll', tabId: 'tab_1', ref: 'e5' },
      { command: 'browser.wait', tabId: 'tab_1', selector: '#ready', timeoutMs: 2000 },
      { command: 'browser.wait', tabId: 'tab_1', text: 'Done' },
      { command: 'browser.wait', tabId: 'tab_1', timeoutMs: 500 },
      { command: 'browser.back', tabId: 'tab_1' },
      { command: 'browser.close', tabId: 'tab_1' }
    ]
    for (const raw of valid) {
      const parsed = parseAgentRequest(raw)
      expect(parsed).not.toBeNull()
      expect(isBrowserRequest(parsed!)).toBe(true)
    }
  })

  it('rejects non-http URLs, embedded credentials, malformed refs, and ambiguous targets', () => {
    const invalid = [
      { command: 'browser.open', url: 'file:///etc/passwd' },
      { command: 'browser.open', url: 'javascript:alert(1)' },
      { command: 'browser.open', url: 'data:text/html,<h1>hi</h1>' },
      { command: 'browser.open', url: 'chrome://settings' },
      { command: 'browser.open', url: 'about:blank' },
      { command: 'browser.open', url: 'https://user:pass@example.com/' },
      { command: 'browser.open', url: 'https://example.com/\n' },
      { command: 'browser.eval', tabId: 'tab_1', code: 'alert(1)' },
      { command: 'browser.click', tabId: 'tab_1' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e1', selector: 'a' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e0' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e1;alert(1)' },
      { command: 'browser.click', tabId: '../bad', ref: 'e1' },
      { command: 'browser.fill', tabId: 'tab_1', value: 'hi' },
      { command: 'browser.fill', tabId: 'tab_1', ref: 'e1', selector: 'input', value: 'hi' },
      { command: 'browser.scroll', tabId: 'tab_1' },
      { command: 'browser.scroll', tabId: 'tab_1', direction: 'down', ref: 'e1' },
      { command: 'browser.scroll', tabId: 'tab_1', direction: 'down', amount: 0 },
      { command: 'browser.scroll', tabId: 'tab_1', direction: 'down', amount: 9000 },
      { command: 'browser.wait', tabId: 'tab_1', selector: '#a', text: 'b' },
      { command: 'browser.wait', tabId: 'tab_1', timeoutMs: 50 },
      { command: 'browser.wait', tabId: 'tab_1', timeoutMs: 20000 },
      { command: 'browser.screenshot', tabId: 'tab_1', format: 'webp' },
      { command: 'browser.screenshot', tabId: 'tab_1', quality: 10 },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'F12' },
      { command: 'browser.hover', tabId: 'tab_1' },
      { command: 'browser.list', extra: true }
    ]
    for (const raw of invalid) {
      expect(parseAgentRequest(raw)).toBeNull()
    }
  })
})

describe('agent browser URL and script helpers', () => {
  it('validates and sanitizes agent URLs strictly', () => {
    expect(isAllowedAgentUrl('http://127.0.0.1:4173/test?x=1#s')).toBe(true)
    expect(isAllowedAgentUrl('https://example.com/a')).toBe(true)
    expect(isAllowedAgentUrl('https://user:pass@example.com/')).toBe(false)
    expect(isAllowedAgentUrl('file:///tmp/a.html')).toBe(false)
    expect(isAllowedAgentUrl('javascript:void(0)')).toBe(false)

    expect(sanitizeAgentUrl('https://user:pass@example.com/path?q=1#h')).toBe('https://example.com/path?q=1#h')
    expect(sanitizeAgentUrl('about:blank')).toBe('')
    expect(sanitizeAgentUrl('file:///etc/hosts')).toBe('')
  })

  it('builds safely serialized isolated-world scripts with password redaction and file input guard', () => {
    const snap = buildSnapshotScript()
    expect(snap).toContain('[redacted]')
    expect(snap).toContain("type === 'password'")
    expect(snap).toContain('shadowRoot')
    expect(buildSnapshotScript(true)).toContain('const readOnly = true')

    const fill = buildFillScript('quote"\'\n`$(rm -rf /)`', 'e1', undefined)
    expect(fill).toContain('File inputs cannot be filled by agents.')
    expect(fill).toContain(JSON.stringify('quote"\'\n`$(rm -rf /)`'))

    const click = buildPrepareClickScript(undefined, 'button[data-id="ok"]')
    expect(click).toContain(JSON.stringify('button[data-id="ok"]'))

    const scroll = buildScrollScript('down', 450, undefined)
    expect(scroll).toContain('"down"')
    expect(scroll).toContain('450')

    const probe = buildWaitProbeScript(undefined, 'Welcome "back"')
    expect(probe).toContain(JSON.stringify('Welcome "back"'))
  })

  it('surfaces AgentError messages while masking unexpected internal errors', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'cooper-agent-err-'))
    const server = await listenForAgents(directory, 'dev', async (_signal, op) => {
      if (op.command === 'browser.list') throw new AgentError('Unknown agent tab "tab_missing".')
      throw new Error('secret internal stack')
    })
    try {
      const { endpoint, token } = JSON.parse(readFileSync(server.file, 'utf8'))
      const call = (command: string) => new Promise<string>((resolve, reject) => {
        const socket = createConnection(endpoint)
        let data = ''
        socket.on('data', chunk => { data += chunk })
        socket.once('error', reject)
        socket.once('close', () => resolve(data))
        socket.write(JSON.stringify({ token, version: 1, command }) + '\n')
      })
      expect(JSON.parse(await call('browser.list'))).toEqual({ error: 'Unknown agent tab "tab_missing".' })
      expect(JSON.parse(await call('workspace.inspect'))).toEqual({ error: 'Access denied, profile changed or operation failed' })
    } finally {
      server.stop()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
