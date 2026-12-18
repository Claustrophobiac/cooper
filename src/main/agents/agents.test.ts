import { mkdtempSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { expect, it, vi } from 'vitest'
import { PathEngine } from '../paths'
import { inspectWorkspace } from './workspace'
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
