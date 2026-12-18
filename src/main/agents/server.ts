import { parseWorkspaceRequest, type WorkspaceRequest } from '../../shared/agent-protocol'
import { randomBytes } from 'node:crypto'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { writeFileSync, rmSync } from 'node:fs'
import { once } from 'node:events'

export class PlanError extends Error {}

export async function listenForAgents(directory: string, channel: string, request: (signal: AbortSignal, operation: WorkspaceRequest) => Promise<unknown>) {
  const token = randomBytes(32).toString('hex')
  const name = 'cooper-' + randomBytes(16).toString('hex')
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '/tmp/' + name
  const file = join(directory, `agent-access-${channel}.json`)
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
      let operation
      try {
        const message = JSON.parse(input)
        const { token: supplied, version, ...params } = message
        operation = parseWorkspaceRequest(params)
        if (stopped || version !== 1 || supplied !== token || !operation) return socket.destroy()
      } catch {
        return socket.destroy()
      }
      if (pending) return socket.end('{"error":"Approval already pending"}\n')
      pending = true
      try {
        const result = await request(controller.signal, operation)
        if (!stopped && !socket.destroyed) socket.end(JSON.stringify({ result }) + '\n')
      } catch (error) {
        const message = error instanceof PlanError ? error.message : 'Access denied, profile changed or operation failed'
        if (!stopped && !socket.destroyed) socket.end(JSON.stringify({ error: message }) + '\n')
      } finally {
        pending = false
      }
    })
  })
  server.maxConnections = 8
  function stop() {
    if (stopped) return
    stopped = true
    server.close()
    for (const socket of sockets) socket.destroy()
    rmSync(file, { force: true })
  }
  server.listen(endpoint)
  await once(server, 'listening')
  try {
    rmSync(file, { force: true })
    writeFileSync(file, JSON.stringify({ endpoint, token }), { mode: 0o600, flag: 'wx' })
  } catch (error) {
    server.close()
    throw error
  }
  return { file, stop }
}
