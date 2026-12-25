import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createConnection } from 'node:net'
import { describe, expect, it } from 'vitest'
import { parseAgentClient } from '../../shared/agent-protocol'
import { AgentCoordinator } from './sessions'
import { listenForAgents } from './server'

describe('agent client parsing and coordinator', () => {
  it('validates optional client identity and rejects control chars or extra fields', () => {
    expect(parseAgentClient(undefined)).toEqual({ id: 'default', name: 'Local tool' })
    expect(parseAgentClient({ id: 'mcp_1234', name: 'Claude Code' })).toEqual({ id: 'mcp_1234', name: 'Claude Code' })
    expect(parseAgentClient({ id: 'cli' })).toEqual({ id: 'cli', name: 'Local tool' })

    expect(parseAgentClient({ id: '../evil' })).toBeNull()
    expect(parseAgentClient({ id: 'a', name: 'bad\nname' })).toBeNull()
    expect(parseAgentClient({ id: 'a', extra: true })).toBeNull()
    expect(parseAgentClient('cli')).toBeNull()
  })

  it('tracks per-client approvals independently and prevents stacked approval prompts', async () => {
    const coord = new AgentCoordinator()
    coord.touch({ id: 'a', name: 'Claude Code' })
    coord.touch({ id: 'b', name: 'Codex' })
    expect(coord.isBrowserApproved('a')).toBe(false)
    expect(coord.isBrowserApproved('b')).toBe(false)

    // Approval covers one profile's workspace. Isolated tabs belong to no profile.
    coord.approveProfile('a', 'personal')
    expect(coord.isProfileApproved('a', 'personal')).toBe(true)
    expect(coord.isProfileApproved('a', 'work')).toBe(false)
    expect(coord.isBrowserApproved('a')).toBe(true)
    expect(coord.isProfileApproved('b', 'personal')).toBe(false)
    expect(coord.isBrowserApproved('b')).toBe(false)

    // Records bounded activity entries, newest first
    for (let i = 0; i < 35; i++) {
      coord.recordActivity({ id: 'a', name: 'Claude Code' }, 'workspace.inspect', i % 2 ? 'allowed' : 'denied', `run-${i}`)
    }
    const log = coord.listActivity()
    expect(log).toHaveLength(30)
    expect(log[0].detail).toBe('run-34')
    expect(log[29].detail).toBe('run-5')

    let release!: () => void
    const first = coord.withApprovalPrompt(() => new Promise<string>(resolve => {
      release = () => resolve('ok')
    }))
    await expect(coord.withApprovalPrompt(async () => 'second')).rejects.toThrow('Approval already pending')
    release()
    expect(await first).toBe('ok')
    expect(await coord.withApprovalPrompt(async () => 'after')).toBe('after')

    coord.revokeClient('a')
    expect(coord.isProfileApproved('a', 'personal')).toBe(false)
    expect(coord.listSessions().map(s => s.id)).toEqual(['b'])
    coord.clear()
    expect(coord.listSessions()).toEqual([])
  })

  it('tracks multi-origin authenticated approvals scoped per client and profile', () => {
    const coord = new AgentCoordinator()
    coord.touch({ id: 'agent-1', name: 'Claude Code' })
    coord.approveOrigin('agent-1', 'profile-a', 'https://app.example.com')
    coord.approveOrigin('agent-1', 'profile-a', 'https://accounts.google.com')

    expect(coord.isOriginApproved('agent-1', 'profile-a', 'https://app.example.com')).toBe(true)
    expect(coord.isOriginApproved('agent-1', 'profile-a', 'https://accounts.google.com')).toBe(true)
    expect(coord.isOriginApproved('agent-1', 'profile-b', 'https://app.example.com')).toBe(false)
    expect(coord.isOriginApproved('agent-2', 'profile-a', 'https://app.example.com')).toBe(false)
    expect(coord.listSessions()[0].approvedOrigins).toEqual(['https://app.example.com', 'https://accounts.google.com'])
    // One signed-in site covers work in that tab, never a new signed-out tab.
    expect(coord.isBrowserApproved('agent-1')).toBe(false)
    expect(coord.mayRunBrowserCommand('agent-1', 'browser.click')).toBe(true)
    expect(coord.mayRunBrowserCommand('agent-1', 'browser.open')).toBe(false)
    expect(coord.mayRunBrowserCommand('agent-2', 'browser.click')).toBe(false)

    coord.revokeClient('agent-1')
    expect(coord.hasAnyOriginApproved('agent-1')).toBe(false)
    expect(coord.mayRunBrowserCommand('agent-1', 'browser.click')).toBe(false)
  })

  it('serializes conflicting workspace commands while allowing distinct agents to browse concurrently', async () => {
    const coord = new AgentCoordinator()
    const controller = new AbortController()
    const order: string[] = []

    const w1 = coord.serializeWorkspace(controller.signal, async () => {
      order.push('w1-start')
      await new Promise(r => setTimeout(r, 30))
      order.push('w1-end')
    })
    const w2 = coord.serializeWorkspace(controller.signal, async () => {
      order.push('w2-start')
      order.push('w2-end')
    })
    await Promise.all([w1, w2])
    expect(order).toEqual(['w1-start', 'w1-end', 'w2-start', 'w2-end'])

    // Distinct clients overlap in parallel; same client serializes
    const events: string[] = []
    let releaseA1!: () => void
    const a1 = coord.serializeClient('agent-a', controller.signal, async () => {
      events.push('a1-start')
      await new Promise<void>(resolve => { releaseA1 = resolve })
      events.push('a1-end')
    })
    const a2 = coord.serializeClient('agent-a', controller.signal, async () => {
      events.push('a2-start')
    })
    const b1 = coord.serializeClient('agent-b', controller.signal, async () => {
      events.push('b1-done')
    })
    await b1
    // b1 completed while a1 was still waiting, and a2 waited behind a1
    expect(events).toEqual(['a1-start', 'b1-done'])
    releaseA1()
    await Promise.all([a1, a2])
    expect(events).toEqual(['a1-start', 'b1-done', 'a1-end', 'a2-start'])
  })

  it('supports concurrent multi-agent sockets and drops invalid client headers', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'cooper-multi-'))
    const seen: string[] = []
    let releaseFirst!: () => void
    const server = await listenForAgents(directory, 'dev', async (_signal, _op, client) => {
      seen.push(client.id)
      if (client.id === 'first') {
        await new Promise<void>(resolve => { releaseFirst = resolve })
      }
      return { who: client.id, name: client.name }
    }, { concurrent: true })
    try {
      const { endpoint, token } = JSON.parse(readFileSync(server.file, 'utf8'))
      if (process.platform !== 'win32') {
        expect(statSync(dirname(endpoint)).mode & 0o777).toBe(0o700)
      }
      const send = (payload: Record<string, unknown>) => new Promise<string>((resolve, reject) => {
        const socket = createConnection(endpoint)
        let data = ''
        socket.on('data', chunk => { data += chunk })
        socket.once('error', reject)
        socket.once('close', () => resolve(data))
        socket.write(JSON.stringify({ token, version: 1, command: 'browser.list', ...payload }) + '\n')
      })

      expect(await send({ client: { id: '../bad' } })).toBe('')
      expect(await send({ client: { id: 'ok', name: 'bad\x00name' } })).toBe('')

      const p1 = send({ client: { id: 'first', name: 'Claude Code' } })
      const p2 = send({ client: { id: 'second', name: 'Codex' } })
      expect(JSON.parse(await p2)).toEqual({ result: { who: 'second', name: 'Codex' } })
      releaseFirst()
      expect(JSON.parse(await p1)).toEqual({ result: { who: 'first', name: 'Claude Code' } })
      expect(seen).toEqual(['first', 'second'])
      server.stop()
      if (process.platform !== 'win32') expect(existsSync(dirname(endpoint))).toBe(false)
    } finally {
      server.stop()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
