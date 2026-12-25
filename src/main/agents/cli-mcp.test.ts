import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PathEngine } from '../paths'
import { Store } from '../store'
import { listenForAgents } from './server'
import { inspectWorkspace, searchWorkspace } from './workspace'
import { WorkspacePlans } from './plans'
import {
  HELP_TEXT,
  createCooperMcpServer,
  parseBrowserCli,
  parseWorkspaceCli,
  resolveCliClient
} from '../../tools/agent'
import type { AgentRequest } from '../../shared/agent-protocol'

const cleanupFns: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const fn of cleanupFns.splice(0)) await fn()
})

describe('CLI parsers (workspace & browser)', () => {
  it('parses workspace search, preview via inline JSON / stdin / @file, and rejects malformed flags', () => {
    expect(parseWorkspaceCli('search', ['--query', 'boardui', '--limit', '12', '--json'])).toEqual({
      command: 'workspace.search',
      query: 'boardui',
      limit: 12
    })
    expect(parseWorkspaceCli('search', ['design', '--json'])).toEqual({
      command: 'workspace.search',
      query: 'design'
    })
    expect(() => parseWorkspaceCli('search', ['--query', 'x', '--limit', 'abc'])).toThrow(/integer --limit/)
    expect(() => parseWorkspaceCli('search', [])).toThrow(/Invalid workspace request/)

    const steps = [{ op: 'deleteFolder', id: 'f1' }]
    expect(parseWorkspaceCli('preview', ['--steps', JSON.stringify(steps)])).toEqual({
      command: 'workspace.preview',
      steps
    })
    expect(parseWorkspaceCli('preview', ['--steps', '-'], () => JSON.stringify(steps))).toEqual({
      command: 'workspace.preview',
      steps
    })

    const dir = mkdtempSync(join(tmpdir(), 'cooper-cli-steps-'))
    cleanupFns.push(() => rmSync(dir, { recursive: true, force: true }))
    const stepsFile = join(dir, 'plan.json')
    writeFileSync(stepsFile, JSON.stringify([{ op: 'movePaths', ids: ['p1', 'p2'], destinationId: null }]))
    expect(parseWorkspaceCli('preview', ['--steps', `@${stepsFile}`, '--json'])).toEqual({
      command: 'workspace.preview',
      steps: [{ op: 'movePaths', ids: ['p1', 'p2'], destinationId: null }]
    })

    expect(HELP_TEXT.root).toContain('mcp')
    expect(HELP_TEXT.workspace).toContain('search')
    expect(HELP_TEXT.workspace).toContain('@file.json')
    expect(HELP_TEXT.browser).toContain('query')
    expect(HELP_TEXT.browser).toContain('--allow-origin')
    expect(HELP_TEXT.browser).toContain('--annotate')
  })

  it('parses browser open --allow-origin, browser query, and targeted/annotated screenshot flags', () => {
    const open = parseBrowserCli('open', [
      'https://app.example.com/dashboard',
      '--authenticated',
      '--allow-origin', 'https://accounts.google.com',
      '--allow-origin', 'https://auth.example.com',
      '--session', 'cli_1'
    ])
    expect(open.sessionId).toBe('cli_1')
    expect(open.operation).toEqual({
      command: 'browser.open',
      url: 'https://app.example.com/dashboard',
      authenticated: true,
      allowedOrigins: ['https://accounts.google.com', 'https://auth.example.com']
    })

    // --allow-origin without --authenticated must be rejected
    expect(() => parseBrowserCli('open', [
      'https://app.example.com/',
      '--allow-origin', 'https://accounts.google.com'
    ])).toThrow(/Invalid browser request/)

    const query = parseBrowserCli('query', [
      'tab_1',
      '--selector', '.card > h2',
      '--styles', 'color, font-size, --accent',
      '--attrs', 'data-id,href',
      '--text',
      '--limit', '15',
      '--json'
    ])
    expect(query.operation).toEqual({
      command: 'browser.query',
      tabId: 'tab_1',
      selector: '.card > h2',
      styles: ['color', 'font-size', '--accent'],
      attributes: ['data-id', 'href'],
      includeText: true,
      limit: 15
    })
    expect(() => parseBrowserCli('query', ['tab_1', '--selector', '.card', '--limit', 'nope'])).toThrow(/integer --limit/)

    const shot = parseBrowserCli('screenshot', [
      'tab_1',
      '--ref', 'e7',
      '--annotate',
      '--format', 'jpeg',
      '--quality', '85',
      '--out', '/tmp/shot.jpg'
    ])
    expect(shot.outFile).toBe('/tmp/shot.jpg')
    expect(shot.operation).toEqual({
      command: 'browser.screenshot',
      tabId: 'tab_1',
      ref: 'e7',
      annotate: true,
      format: 'jpeg',
      quality: 85
    })

    // Specifying both --ref and --selector must be rejected
    expect(() => parseBrowserCli('screenshot', [
      'tab_1', '--ref', 'e1', '--selector', '.hero'
    ])).toThrow(/Invalid browser request/)

    // Clipboard shortcuts must surface a clear error in CLI
    expect(() => parseBrowserCli('press-key', [
      'tab_1', 'v', '--modifiers', 'control'
    ])).toThrow(/copy, cut or paste/i)
  })
})

describe('end-to-end MCP client <-> Cooper MCP server <-> local Unix socket', () => {
  it('registers all 26 tools and executes workspace & browser upgrades over live socket', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-mcp-e2e-'))
    const engine = new PathEngine()
    const profile = engine.ensureSpace()
    const design = engine.createSection(profile.id, 'Design')
    const emptyFolder = engine.createFolder(profile.id, 'Scratch', design.id)
    const tools = engine.createFolder(profile.id, 'Tools', design.id)
    const p1 = engine.createPath(profile.id)
    const n1 = engine.addNode(p1.id, null, 'https://boardui.com/docs?token=secret', { focus: true })
    n1.title = 'BoardUI Docs'
    const p2 = engine.createPath(profile.id)
    const n2 = engine.addNode(p2.id, null, 'https://aicss.dev/components', { focus: true })
    n2.title = 'AICSS Components'
    engine.currentPathId = p1.id
    const store = new Store(':memory:')
    store.save(engine.drainChanges(), engine.currentPathId, profile.id)
    const plans = new WorkspacePlans(() => false)

    const receivedBrowserOps: AgentRequest[] = []
    const socketServer = await listenForAgents(dir, 'beta', async (_signal, op) => {
      switch (op.command) {
        case 'workspace.inspect':
          return inspectWorkspace(engine, profile.id, { spaceId: op.spaceId, summaryOnly: op.summaryOnly })
        case 'workspace.search':
          return searchWorkspace(engine, profile.id, op.query, op.limit)
        case 'workspace.preview':
          return plans.preview(engine, op.steps)
        case 'workspace.apply':
          return plans.apply(engine, store, op.planId)
        case 'browser.open':
          receivedBrowserOps.push(op)
          return {
            tabId: 'tab_auth1',
            url: op.url,
            title: 'App',
            canGoBack: false,
            viewport: { width: 1280, height: 800, mobile: false },
            authenticatedOrigin: 'https://app.example.com',
            authenticatedOrigins: ['https://app.example.com', ...(op.allowedOrigins ?? [])]
          }
        case 'browser.query':
          receivedBrowserOps.push(op)
          return {
            tabId: op.tabId,
            url: 'https://app.example.com/',
            title: 'App',
            selector: op.selector,
            total: 1,
            elements: [{ tag: 'h1', role: 'h1', visible: true, rect: { x: 10, y: 20, width: 200, height: 32 }, styles: { color: 'rgb(17, 17, 17)' } }],
            untrusted: true
          }
        case 'browser.screenshot':
          receivedBrowserOps.push(op)
          return {
            tabId: op.tabId,
            url: 'https://app.example.com/',
            title: 'App',
            mimeType: 'image/png',
            width: 200,
            height: 32,
            clipped: true,
            annotated: true,
            annotationCount: 4,
            dataBase64: Buffer.from('fake-png-bytes').toString('base64')
          }
        default:
          return { ok: true }
      }
    }, { concurrent: true })

    const mcpServer = createCooperMcpServer(socketServer.file)
    const client = new Client({ name: 'Test Agent', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    cleanupFns.push(async () => {
      await client.close().catch(() => {})
      await mcpServer.close().catch(() => {})
      socketServer.stop()
      store.close()
      rmSync(dir, { recursive: true, force: true })
    })

    await mcpServer.connect(serverTransport)
    await client.connect(clientTransport)

    // 1. Verify all 26 MCP tools (8 workspace + 18 browser) are registered
    const { tools: listed } = await client.listTools()
    const names = listed.map(t => t.name)
    expect(names).toHaveLength(26)
    expect(names).toContain('workspace_search')
    expect(names).toContain('browser_query')
    expect(names).toContain('browser_open')
    expect(names).toContain('browser_screenshot')

    // 2. workspace_inspect returns explicit active focus
    const inspectRes = await client.callTool({ name: 'workspace_inspect', arguments: { summaryOnly: true } })
    const inspectData = JSON.parse((inspectRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(inspectData.active).toEqual({
      spaceId: null,
      folderId: null,
      pathId: p1.id,
      tabId: n1.id,
      pinId: null
    })

    // 3. workspace_search finds BoardUI and redacts URL query secret
    const searchRes = await client.callTool({ name: 'workspace_search', arguments: { query: 'boardui', limit: 5 } })
    const searchText = (searchRes.content as Array<{ type: string; text: string }>)[0].text
    expect(searchText).not.toContain('token=secret')
    const searchData = JSON.parse(searchText)
    expect(searchData.results[0]).toMatchObject({ kind: 'tab', id: n1.id, active: true })

    // 4. workspace_preview + workspace_apply with bulk movePaths + deleteFolder + reorderPath
    const previewRes = await client.callTool({
      name: 'workspace_preview',
      arguments: {
        steps: [
          { op: 'movePaths', ids: [p1.id, p2.id], destinationId: tools.id },
          { op: 'deleteFolder', id: emptyFolder.id },
          { op: 'reorderPath', id: p2.id, beforeId: p1.id }
        ]
      }
    })
    const previewData = JSON.parse((previewRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(previewData.planId).toBeTruthy()
    const applyRes = await client.callTool({ name: 'workspace_apply', arguments: { planId: previewData.planId } })
    const applyData = JSON.parse((applyRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(applyData.checkpointId).toBeTruthy()
    expect(engine.folders.has(emptyFolder.id)).toBe(false)
    expect(engine.pathsInFolder(tools.id).map(p => p.id)).toEqual([p2.id, p1.id])

    // 5. browser_open with OAuth allowedOrigins, browser_query, and browser_screenshot (ref + annotate)
    const openRes = await client.callTool({
      name: 'browser_open',
      arguments: {
        url: 'https://app.example.com/',
        authenticated: true,
        allowedOrigins: ['https://accounts.google.com']
      }
    })
    const openData = JSON.parse((openRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(openData.authenticatedOrigins).toEqual(['https://app.example.com', 'https://accounts.google.com'])

    const queryRes = await client.callTool({
      name: 'browser_query',
      arguments: { tabId: 'tab_auth1', selector: 'h1', styles: ['color'], includeText: true }
    })
    const queryData = JSON.parse((queryRes.content as Array<{ type: string; text: string }>)[0].text)
    expect(queryData.total).toBe(1)
    expect(queryData.elements[0].styles.color).toBe('rgb(17, 17, 17)')

    const shotRes = await client.callTool({
      name: 'browser_screenshot',
      arguments: { tabId: 'tab_auth1', ref: 'e1', annotate: true }
    })
    const blocks = shotRes.content as Array<{ type: string; data?: string; mimeType?: string; text?: string }>
    expect(blocks[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    expect(JSON.parse(blocks[1].text!)).toMatchObject({ clipped: true, annotated: true, annotationCount: 4 })
    expect(receivedBrowserOps.map(o => o.command)).toEqual(['browser.open', 'browser.query', 'browser.screenshot'])

    // 6. browser_press_key blocks clipboard shortcuts with a clear MCP error
    const pasteRes = await client.callTool({
      name: 'browser_press_key',
      arguments: { tabId: 'tab_auth1', key: 'v', modifiers: ['control'] }
    })
    expect(pasteRes.isError).toBe(true)
    expect((pasteRes.content as Array<{ type: string; text: string }>)[0].text).toMatch(/copy, cut or paste/i)
  })

  it('derives stable per-terminal CLI session IDs so browser commands chain while isolating distinct terminals', () => {
    const termA1 = resolveCliClient(undefined, { TERM_SESSION_ID: 'term-A' })
    const termA2 = resolveCliClient(undefined, { TERM_SESSION_ID: 'term-A' })
    const termB = resolveCliClient(undefined, { TERM_SESSION_ID: 'term-B' })
    expect(termA1.id).toMatch(/^cli-[0-9a-f]{12}$/)
    expect(termA1.id).toBe(termA2.id)
    expect(termA1.id).not.toBe(termB.id)
    expect(termA1.id).not.toBe('cli')

    expect(resolveCliClient('my_session', {}).id).toBe('my_session')
    expect(resolveCliClient(undefined, { COOPER_AGENT_SESSION: 'env_sess' }).id).toBe('env_sess')
    expect(() => resolveCliClient('../bad session', {})).toThrow(/Invalid session ID/)
  })
})
