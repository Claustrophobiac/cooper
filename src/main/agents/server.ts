import { parseAgentClient, parseAgentRequest, type AgentClient, type AgentRequest } from '../../shared/agent-protocol'
import { randomBytes } from 'node:crypto'
import { createServer, type Socket } from 'node:net'
import { basename, dirname, join } from 'node:path'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'

export class AgentError extends Error {}
export class PlanError extends AgentError {}

export interface ListenOptions {
  /** Allow concurrent requests when the caller coordinates locking and approval prompts. */
  concurrent?: boolean
}

function cleanupStaleEndpoint(configFile: string): void {
  if (process.platform === 'win32') return
  try {
    const raw = JSON.parse(readFileSync(configFile, 'utf8'))
    const old = typeof raw?.endpoint === 'string' ? raw.endpoint : ''
    if (!old) return
    const dir = dirname(old)
    if (basename(dir).startsWith('cooper-sock-')) {
      rmSync(dir, { recursive: true, force: true })
    } else if (dir === '/tmp' && basename(old).startsWith('cooper-')) {
      rmSync(old, { force: true })
    }
  } catch {
    // Missing or unreadable previous config — nothing to clean up.
  }
}

function createEndpoint(): { endpoint: string; sockDir: string | null } {
  if (process.platform === 'win32') {
    return { endpoint: '\\\\.\\pipe\\cooper-' + randomBytes(16).toString('hex'), sockDir: null }
  }
  const base = join(tmpdir(), 'cooper-sock-').length + 10 <= 96 ? tmpdir() : '/tmp'
  const sockDir = mkdtempSync(join(base, 'cooper-sock-'))
  chmodSync(sockDir, 0o700)
  return { endpoint: join(sockDir, 's'), sockDir }
}

export async function listenForAgents(
  directory: string,
  channel: string,
  request: (signal: AbortSignal, operation: AgentRequest, client: AgentClient) => Promise<unknown>,
  options: ListenOptions = {}
) {
  const token = randomBytes(32).toString('hex')
  const file = join(directory, `agent-access-${channel}.json`)
  cleanupStaleEndpoint(file)
  const { endpoint, sockDir } = createEndpoint()
  const sockets = new Set<Socket>()
  let stopped = false
  let pending = false
  const server = createServer(socket => {
    const controller = new AbortController()
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.once('close', () => {
      sockets.delete(socket)
      controller.abort()
    })
    socket.setTimeout(5000, () => socket.destroy())
    let input = ''
    let received = false
    socket.setEncoding('utf8')
    socket.on('data', async chunk => {
      if (received) return socket.destroy()
      input += chunk
      if (input.length > 65536) return socket.destroy()
      if (!input.includes('\n')) return
      received = true
      socket.setTimeout(60000)
      let operation: AgentRequest | null
      let client: AgentClient | null
      try {
        const message = JSON.parse(input)
        const { token: supplied, version, client: rawClient, ...params } = message
        operation = parseAgentRequest(params)
        client = parseAgentClient(rawClient)
        if (stopped || version !== 1 || supplied !== token || !operation || !client) return socket.destroy()
      } catch {
        return socket.destroy()
      }
      if (!options.concurrent && pending) return socket.end('{"error":"Approval already pending"}\n')
      pending = true
      try {
        const result = await request(controller.signal, operation, client)
        if (!stopped && !socket.destroyed) socket.end(JSON.stringify({ result }) + '\n')
      } catch (error) {
        const message = error instanceof AgentError ? error.message : 'Access denied, profile changed or operation failed'
        if (!stopped && !socket.destroyed) socket.end(JSON.stringify({ error: message }) + '\n')
      } finally {
        pending = false
      }
    })
  })
  server.maxConnections = 16
  function stop() {
    if (stopped) return
    stopped = true
    server.close()
    for (const socket of sockets) socket.destroy()
    rmSync(file, { force: true })
    if (sockDir) rmSync(sockDir, { recursive: true, force: true })
  }
  server.listen(endpoint)
  try {
    await once(server, 'listening')
    rmSync(file, { force: true })
    writeFileSync(file, JSON.stringify({ endpoint, token }), { mode: 0o600, flag: 'wx' })
  } catch (error) {
    server.close()
    if (sockDir) rmSync(sockDir, { recursive: true, force: true })
    throw error
  }
  return { file, stop }
}
