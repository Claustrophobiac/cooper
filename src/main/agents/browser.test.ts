import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  CLIPBOARD_SHORTCUT_ERROR,
  isBrowserRequest,
  isClipboardShortcut,
  parseAgentRequest
} from '../../shared/agent-protocol'
import {
  buildAnnotateOverlayScript,
  buildFillScript,
  buildMeasureTargetScript,
  buildPrepareClickScript,
  buildQueryScript,
  buildScrollScript,
  buildSnapshotScript,
  buildWaitProbeScript,
  isAllowedAgentUrl,
  sanitizeAgentUrl
} from './browser-scripts'
import { AgentError, listenForAgents } from './server'
import { pickMatchingCdpChild, virtualKeyCodeForKey, type CdpFrameTree } from './browser'

describe('agent browser protocol validation', () => {
  it('accepts valid browser commands and marks them as browser requests', () => {
    const valid = [
      { command: 'browser.list' },
      { command: 'browser.inspect_active' },
      { command: 'browser.open', url: 'http://localhost:3000/login?next=/app#top' },
      { command: 'browser.open', url: 'https://app.example.com/', authenticated: true, allowedOrigins: ['https://accounts.google.com'] },
      { command: 'browser.navigate', tabId: 'tab_a1b2c3d4e5f6', url: 'https://example.com/' },
      { command: 'browser.snapshot', tabId: 'tab_1' },
      { command: 'browser.query', tabId: 'tab_1', selector: '.card', styles: ['color', '--bg-surface'], attributes: ['data-id', 'href'], includeText: true, limit: 10 },
      { command: 'browser.screenshot', tabId: 'tab_1' },
      { command: 'browser.screenshot', tabId: 'tab_1', format: 'jpeg', quality: 75, ref: 'e4', annotate: true },
      { command: 'browser.screenshot', tabId: 'tab_1', selector: '#hero' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e12' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'f2e4' },
      { command: 'browser.click', tabId: 'tab_1', selector: 'button.primary' },
      { command: 'browser.hover', tabId: 'tab_1', ref: 'e3' },
      { command: 'browser.hover', tabId: 'tab_1', selector: '.menu-trigger' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Escape' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Tab' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'a', modifiers: ['control'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'a', modifiers: ['meta'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'v' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'v', modifiers: ['shift'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Delete' },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Delete', modifiers: ['control'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: '.' },
      { command: 'browser.press_key', tabId: 'tab_1', key: '-' },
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
      { command: 'browser.open', url: 'https://app.example.com/', allowedOrigins: ['https://accounts.google.com'] },
      { command: 'browser.open', url: 'https://app.example.com/', authenticated: true, allowedOrigins: ['https://accounts.google.com/path'] },
      { command: 'browser.eval', tabId: 'tab_1', code: 'alert(1)' },
      { command: 'browser.query', tabId: 'tab_1', selector: '.card', styles: ['color;alert(1)'] },
      { command: 'browser.query', tabId: 'tab_1', selector: '.card', limit: 100 },
      { command: 'browser.screenshot', tabId: 'tab_1', ref: 'e1', selector: '.card' },
      { command: 'browser.click', tabId: 'tab_1' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e1', selector: 'a' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'e0' },
      { command: 'browser.click', tabId: 'tab_1', ref: 'f0e1' },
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
      { command: 'browser.press_key', tabId: 'tab_1', key: 'v', modifiers: ['control'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'V', modifiers: ['control', 'shift'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'v', modifiers: ['meta'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'c', modifiers: ['control'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'C', modifiers: ['meta', 'alt'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'x', modifiers: ['control'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'X', modifiers: ['meta'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Delete', modifiers: ['shift'] },
      { command: 'browser.press_key', tabId: 'tab_1', key: 'Delete', modifiers: ['shift', 'control'] },
      { command: 'browser.hover', tabId: 'tab_1' },
      { command: 'browser.list', extra: true }
    ]
    for (const raw of invalid) {
      expect(parseAgentRequest(raw)).toBeNull()
    }
  })

  it('blocks clipboard shortcuts including Insert combinations and avoids VK 33-46 collisions for printable ASCII', () => {
    expect(CLIPBOARD_SHORTCUT_ERROR).toMatch(/copy, cut or paste/i)
    for (const [key, mods] of [
      ['v', ['control']],
      ['V', ['control', 'shift']],
      ['c', ['meta']],
      ['X', ['meta', 'alt']],
      ['Delete', ['shift']],
      ['Insert', ['shift']],
      ['Insert', ['control']],
      ['Insert', ['meta']]
    ] as const) {
      expect(isClipboardShortcut(key, mods), `${mods.join('+')}+${key}`).toBe(true)
    }
    for (const [key, mods] of [
      ['a', ['control']],
      ['a', ['meta']],
      ['Tab', []],
      ['Escape', []],
      ['v', []],
      ['v', ['shift']],
      ['v', ['alt']],
      ['Delete', []],
      ['Delete', ['control']],
      ['Insert', []],
      ['Insert', ['alt']]
    ] as const) {
      expect(isClipboardShortcut(key, mods), `${mods.join('+')}+${key}`).toBe(false)
    }

    for (let code = 0x20; code <= 0x7e; code++) {
      const ch = String.fromCharCode(code)
      const vk = virtualKeyCodeForKey(ch)
      expect(vk, `printable ASCII ${JSON.stringify(ch)} (${code})`).toBeGreaterThan(0)
      expect(vk < 33 || vk > 46, `printable ASCII ${JSON.stringify(ch)} must not map to VK 33-46 (got ${vk})`).toBe(true)
    }
    expect(virtualKeyCodeForKey('-')).toBe(189)
    expect(virtualKeyCodeForKey('_')).toBe(189)
    expect(virtualKeyCodeForKey('.')).toBe(190)
    expect(virtualKeyCodeForKey('>')).toBe(190)
    expect(virtualKeyCodeForKey('!')).toBe(49)
    expect(virtualKeyCodeForKey('a')).toBe(65)
    expect(virtualKeyCodeForKey('Delete')).toBe(46)
    expect(virtualKeyCodeForKey('Escape')).toBe(27)
    expect(virtualKeyCodeForKey('Tab')).toBe(9)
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

    const query = buildQueryScript('button.primary', { styles: ['color', 'font-size'], attributes: ['value', 'href'], includeText: true, limit: 5 })
    expect(query).toContain('getComputedStyle')
    expect(query).toContain('[redacted]')
    expect(query).toContain(JSON.stringify('button.primary'))

    const measure = buildMeasureTargetScript('e3', undefined)
    expect(measure).toContain(JSON.stringify('e3'))
    expect(measure).toContain('getBoundingClientRect')

    expect(buildAnnotateOverlayScript(true)).toContain('__cooperAgentOverlay')
    expect(buildAnnotateOverlayScript(false)).toContain('existing.remove()')
  })

  it('executes query, measure, and annotate scripts safely against a DOM with Shadow DOM and password redaction', () => {
    const makeEl = (opts: {
      tag: string
      attrs?: Record<string, string>
      text?: string
      value?: string
      rect?: { left: number; top: number; right: number; bottom: number; width: number; height: number }
      styles?: Record<string, string>
      shadowRoot?: { querySelectorAll: (s: string) => unknown[]; querySelector: (s: string) => unknown }
    }) => {
      const attrs = opts.attrs ?? {}
      const rect = opts.rect ?? { left: 12, top: 24, right: 112, bottom: 64, width: 100, height: 40 }
      return {
        tagName: opts.tag.toUpperCase(),
        isConnected: true,
        innerText: opts.text ?? '',
        textContent: opts.text ?? '',
        value: opts.value ?? '',
        href: attrs.href ?? '',
        shadowRoot: opts.shadowRoot ?? null,
        closest: () => null,
        getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
        getBoundingClientRect: () => rect,
        scrollIntoView: () => {},
        __styles: opts.styles ?? { display: 'block', visibility: 'visible', opacity: '1', color: 'rgb(10, 20, 30)' }
      }
    }

    const linkEl = makeEl({
      tag: 'a',
      attrs: { href: 'https://user:secret@example.com/docs', 'data-id': 'cta' },
      text: 'Read Docs',
      styles: { display: 'inline-block', visibility: 'visible', opacity: '1', color: 'rgb(37, 99, 235)', 'font-size': '14px' }
    })
    const pwEl = makeEl({
      tag: 'input',
      attrs: { type: 'password', value: 'hunter2', 'aria-label': 'Password' },
      value: 'hunter2'
    })
    const shadowBtn = makeEl({
      tag: 'button',
      attrs: { 'data-shadow': 'yes' },
      text: 'Inside Shadow'
    })
    const hostEl = makeEl({
      tag: 'div',
      shadowRoot: {
        querySelectorAll: (sel: string) => (sel === '*' || sel.includes('button') ? [shadowBtn] : []),
        querySelector: (sel: string) => (sel.includes('button') ? shadowBtn : null)
      }
    })

    const createdNodes = new Map<string, { id: string; children: unknown[]; remove: () => void; appendChild: (c: unknown) => void; style: { cssText: string } }>()
    const docEl = {
      appendChild: (node: { id: string }) => { createdNodes.set(node.id, node as never) }
    }
    const sandbox: Record<string, unknown> = {
      URL,
      location: { href: 'https://example.com/' },
      window: {
        innerWidth: 1280,
        innerHeight: 800,
        getComputedStyle: (el: { __styles?: Record<string, string> }) => ({
          display: el.__styles?.display ?? 'block',
          visibility: el.__styles?.visibility ?? 'visible',
          opacity: el.__styles?.opacity ?? '1',
          getPropertyValue: (prop: string) => el.__styles?.[prop] ?? ''
        })
      },
      document: {
        documentElement: docEl,
        body: { innerText: 'Read Docs Inside Shadow', appendChild: docEl.appendChild },
        getElementById: (id: string) => createdNodes.get(id) ?? null,
        createElement: () => {
          const node = {
            id: '',
            textContent: '',
            style: { cssText: '' },
            children: [] as unknown[],
            appendChild(child: unknown) { this.children.push(child) },
            remove() { createdNodes.delete(this.id) }
          }
          return node
        },
        querySelector: (sel: string) => {
          if (sel === '::invalid[') throw new SyntaxError('invalid')
          if (sel === 'a') return linkEl
          if (sel === 'input') return pwEl
          return null
        },
        querySelectorAll: (sel: string) => {
          if (sel === '::invalid[') throw new SyntaxError('invalid')
          if (sel === '*') return [hostEl, linkEl, pwEl]
          if (sel === 'a, input, button') return [linkEl, pwEl]
          if (sel === 'input') return [pwEl]
          return []
        }
      }
    }
    sandbox.globalThis = sandbox

    // Invalid CSS selector returns structured error
    const invalidRes = runInNewContext(buildQueryScript('::invalid['), sandbox) as { error?: string }
    expect(invalidRes.error).toBe('Invalid CSS selector.')

    // Query traverses Shadow DOM, reads computed styles, strips credentials from href, redacts password value
    const queryRes = runInNewContext(
      buildQueryScript('a, input, button', {
        styles: ['color', 'font-size'],
        attributes: ['href', 'data-id', 'value', 'data-shadow'],
        includeText: true,
        limit: 10
      }),
      sandbox
    ) as { total: number; elements: Array<{ tag: string; text?: string; attributes?: Record<string, string | null>; styles?: Record<string, string> }> }
    expect(queryRes.total).toBe(3)
    expect(queryRes.elements[0]).toMatchObject({
      tag: 'a',
      text: 'Read Docs',
      attributes: { href: 'https://example.com/docs', 'data-id': 'cta' },
      styles: { color: 'rgb(37, 99, 235)', 'font-size': '14px' }
    })
    expect(queryRes.elements[1].attributes?.value).toBe('[redacted]')
    expect(queryRes.elements[1].text).toBeUndefined()
    expect(queryRes.elements[2]).toMatchObject({ tag: 'button', text: 'Inside Shadow', attributes: { 'data-shadow': 'yes' } })

    // Measure clamps target rect to viewport
    const rect = runInNewContext(buildMeasureTargetScript(undefined, 'a'), sandbox) as { x: number; y: number; width: number; height: number }
    expect(rect).toEqual({ x: 12, y: 24, width: 100, height: 40 })

    // Annotate overlay creates badges and cleanly removes itself
    const shown = runInNewContext(buildAnnotateOverlayScript(true), sandbox) as { count: number }
    expect(shown.count).toBeGreaterThan(0)
    expect(createdNodes.has('__cooperAgentOverlay')).toBe(true)
    const removed = runInNewContext(buildAnnotateOverlayScript(false), sandbox) as { removed: boolean }
    expect(removed.removed).toBe(true)
    expect(createdNodes.has('__cooperAgentOverlay')).toBe(false)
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

  it('pickMatchingCdpChild never resolves a cross-origin OOPIF to an unrelated local sibling frame', () => {
    const bankLocal = { url: 'https://bank.example/transfer', name: 'auth', origin: 'https://bank.example' }
    const ssoOopif = { url: 'https://sso.example/login', name: 'auth', origin: 'https://sso.example' }
    const siblings = [bankLocal, ssoOopif]
    // Page.getFrameTree on main session contains ONLY the local frame (not the cross-process SSO OOPIF).
    const localCandidates: CdpFrameTree[] = [
      { frame: { id: 'cdp_bank', url: 'https://bank.example/transfer', name: 'auth', securityOrigin: 'https://bank.example' } }
    ]

    // Must return undefined for ssoOopif (even though both share name="auth" and index exists),
    // forcing runInFrame to locate ssoOopif via Target.getTargets!
    expect(pickMatchingCdpChild(ssoOopif, siblings, localCandidates)).toBeUndefined()
    // Local frame still matches itself cleanly.
    expect(pickMatchingCdpChild(bankLocal, siblings, localCandidates)?.frame.id).toBe('cdp_bank')

    // Even when two OOPIF candidates exist, origin + URL match picks the exact right one.
    const oopifCandidates: CdpFrameTree[] = [
      { frame: { id: 'cdp_bank_2', url: 'https://bank.example/other', name: 'auth', securityOrigin: 'https://bank.example' } },
      { frame: { id: 'cdp_sso', url: 'https://sso.example/login', name: 'auth', securityOrigin: 'https://sso.example' } }
    ]
    expect(pickMatchingCdpChild(ssoOopif, siblings, oopifCandidates)?.frame.id).toBe('cdp_sso')
  })
})
