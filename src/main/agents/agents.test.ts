import { mkdtempSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { expect, it, vi } from 'vitest'
import { PathEngine } from '../paths'
import { inspectWorkspace, searchWorkspace } from './workspace'
import { listenForAgents } from './server'

it('limits inspection to the approved profile, preserves trees and strips URL secrets', () => {
  const engine = new PathEngine()
  const profile = engine.ensureSpace()
  const other = engine.createSpace('Other')
  const hidden = engine.createPath(other.id)
  engine.addNode(hidden.id, null, 'https://other.test/', { focus: true })
  const path = engine.createPath(profile.id)
  const root = engine.addNode(path.id, null, 'https://user:pass@example.org/path?token=abc#secret', { focus: true })
  engine.addNode(path.id, root.id, 'file:///private/data', { focus: true })
  root.title = root.url
  engine.startDetour(root.id)
  root.url = 'https://login.test/temporary'
  root.title = 'Temporary login'
  const result = inspectWorkspace(engine, profile.id)
  expect(result.tabs).toHaveLength(2)
  expect(result.tabs[0].url).toBe('https://example.org/path')
  expect(result.tabs[1]).toMatchObject({ parentId: root.id, url: null })
  expect(JSON.stringify(result)).not.toMatch(/Temporary login|login.test|other.test|token=abc|private\/data|user:pass/)
  expect(() => inspectWorkspace(engine, other.id)).toThrow('Profile changed')
})

it('reports explicit active focus (path or pin) and searches active profile safely', () => {
  const engine = new PathEngine()
  const profile = engine.ensureSpace()
  const design = engine.createSection(profile.id, 'Design')
  const tools = engine.createFolder(profile.id, 'Tools', design.id)
  const path = engine.createPath(profile.id, tools.id)
  const tab = engine.addNode(path.id, null, 'https://www.aicss.dev/components/thinking-state?secret=123', { focus: true })
  tab.title = 'Thinking State · AICSS'
  const pin = engine.createPin(profile.id, 'https://mail.google.com/mail/u/0/')
  pin.title = 'Inbox Mail'
  engine.currentPathId = path.id

  const full = inspectWorkspace(engine, profile.id)
  expect(full.active).toEqual({
    spaceId: design.id,
    folderId: tools.id,
    pathId: path.id,
    tabId: tab.id,
    pinId: null
  })
  const summary = inspectWorkspace(engine, profile.id, { summaryOnly: true })
  expect(summary.active).toEqual(full.active)

  const pinFocus = inspectWorkspace(engine, profile.id, { activePinId: pin.id })
  expect(pinFocus.active).toEqual({
    spaceId: null,
    folderId: null,
    pathId: null,
    tabId: null,
    pinId: pin.id
  })

  const search = searchWorkspace(engine, profile.id, 'thinking aicss')
  expect(search.untrusted).toBe(true)
  expect(search.totalMatches).toBeGreaterThanOrEqual(1)
  expect(search.results.some(r => r.kind === 'tab' && r.id === tab.id && r.active)).toBe(true)
  expect(JSON.stringify(search)).not.toContain('secret=123')

  const pinSearch = searchWorkspace(engine, profile.id, 'inbox', 10, pin.id)
  expect(pinSearch.results[0]).toMatchObject({ kind: 'pin', id: pin.id, active: true })

  // Cross-profile items and temporary detour URLs/titles are never matched or leaked
  const other = engine.createSpace('Work')
  const hiddenPath = engine.createPath(other.id)
  const hiddenNode = engine.addNode(hiddenPath.id, null, 'https://secret.work/thinking', { focus: true })
  hiddenNode.title = 'Secret Thinking'
  engine.switchSpace(profile.id)
  engine.startDetour(tab.id)
  tab.url = 'https://sso.login.test/oauth?code=999'
  tab.title = 'SSO Detour'

  const afterDetour = searchWorkspace(engine, profile.id, 'sso detour')
  expect(afterDetour.totalMatches).toBe(0)
  const isolated = searchWorkspace(engine, profile.id, 'secret')
  expect(isolated.totalMatches).toBe(0)
})

it('rejects invalid clients and mutations, prompts per read, revokes in-flight reads', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cooper-agents-'))
  const approve = vi.fn(async (_signal: AbortSignal) => ({ name: 'Approved' }))
  const server = await listenForAgents(directory, 'dev', approve)
  try {
    const { endpoint, token } = JSON.parse(readFileSync(server.file, 'utf8'))
    if (process.platform !== 'win32') expect(statSync(server.file).mode & 0o777).toBe(0o600)
    const call = (patch = {}) => new Promise<string>((resolve, reject) => {
      const socket = createConnection(endpoint)
      let data = ''
      socket.on('data', chunk => { data += chunk })
      socket.once('error', reject)
      socket.once('close', () => resolve(data))
      socket.write(JSON.stringify({ token, version: 1, command: 'workspace.inspect', ...patch }) + '\n')
    })
    expect(await call({ token: 'wrong' })).toBe('')
    expect(await call({ command: 'spaces.delete' })).toBe('')
    expect(await call({ version: 2 })).toBe('')
    for (const days of [0, 0.5, '30', 36501]) {
      expect(await call({ command: 'workspace.find_inactive', days })).toBe('')
    }
    expect(await call({ command: 'workspace.restore' })).toBe('')
    expect(await call({ command: 'workspace.checkpoint', profileId: 'other' })).toBe('')
    expect(approve).not.toHaveBeenCalled()
    approve.mockRejectedValueOnce(new Error('private reason'))
    expect(await call()).toContain('Access denied')
    expect(JSON.parse(await call())).toEqual({ result: { name: 'Approved' } })
    approve.mockImplementationOnce(signal => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('stopped')))
    }))
    const pending = call()
    await vi.waitFor(() => expect(approve).toHaveBeenCalledTimes(3))
    expect(await call()).toContain('Approval already pending')
    server.stop()
    expect(await pending).toBe('')
    expect(existsSync(server.file)).toBe(false)
    await vi.waitFor(() => expect(approve.mock.calls[2][0].aborted).toBe(true))
  } finally {
    server.stop()
    rmSync(directory, { recursive: true, force: true })
  }
})
