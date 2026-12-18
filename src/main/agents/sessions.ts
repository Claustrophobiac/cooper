import type { AgentClient } from '../../shared/agent-protocol'
import { AgentError } from './server'

export interface AgentSessionInfo {
  id: string
  name: string
  browserApproved: boolean
  lastSeenAt: number
}

// Serializes conflicting workspace operations, isolates per-agent browser lanes,
// and ensures at most one native approval prompt is open at any time.
export class AgentCoordinator {
  private sessions = new Map<string, AgentSessionInfo>()
  private approvedOrigins = new Map<string, Set<string>>()
  private workspaceTail: Promise<void> = Promise.resolve()
  private clientLanes = new Map<string, Promise<void>>()
  private prompting = false

  touch(client: AgentClient): AgentSessionInfo {
    const existing = this.sessions.get(client.id)
    if (existing) {
      existing.lastSeenAt = Date.now()
      if (client.name && client.name !== 'Local tool') existing.name = client.name
      return existing
    }
    const created: AgentSessionInfo = {
      id: client.id,
      name: client.name || 'Local tool',
      browserApproved: false,
      lastSeenAt: Date.now()
    }
    this.sessions.set(client.id, created)
    return created
  }

  isBrowserApproved(clientId: string): boolean {
    return this.sessions.get(clientId)?.browserApproved ?? false
  }

  approveBrowser(clientId: string): void {
    const s = this.sessions.get(clientId)
    if (s) s.browserApproved = true
  }

  isOriginApproved(clientId: string, profileId: string, origin: string): boolean {
    return this.approvedOrigins.get(clientId)?.has(`${profileId}::${origin}`) ?? false
  }

  hasAnyOriginApproved(clientId: string): boolean {
    return (this.approvedOrigins.get(clientId)?.size ?? 0) > 0
  }

  approveOrigin(clientId: string, profileId: string, origin: string): void {
    let set = this.approvedOrigins.get(clientId)
    if (!set) {
      set = new Set()
      this.approvedOrigins.set(clientId, set)
    }
    set.add(`${profileId}::${origin}`)
  }

  listSessions(): AgentSessionInfo[] {
    return [...this.sessions.values()].map(s => ({ ...s }))
  }

  revokeClient(clientId: string): void {
    this.sessions.delete(clientId)
    this.approvedOrigins.delete(clientId)
    this.clientLanes.delete(clientId)
  }

  clear(): void {
    this.sessions.clear()
    this.approvedOrigins.clear()
    this.clientLanes.clear()
  }

  async withApprovalPrompt<T>(fn: () => Promise<T>): Promise<T> {
    if (this.prompting) throw new AgentError('Approval already pending')
    this.prompting = true
    try {
      return await fn()
    } finally {
      this.prompting = false
    }
  }

  serializeWorkspace<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
    const prev = this.workspaceTail
    let release!: () => void
    const next = new Promise<void>(resolve => { release = resolve })
    this.workspaceTail = prev.then(() => next)
    return (async () => {
      await prev
      try {
        if (signal.aborted) throw new AgentError('Agent operation stopped.')
        return await fn()
      } finally {
        release()
      }
    })()
  }

  serializeClient<T>(clientId: string, signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
    const prev = this.clientLanes.get(clientId) ?? Promise.resolve()
    let release!: () => void
    const next = new Promise<void>(resolve => { release = resolve })
    const chained = prev.then(() => next)
    this.clientLanes.set(clientId, chained)
    return (async () => {
      await prev
      try {
        if (signal.aborted) throw new AgentError('Agent operation stopped.')
        return await fn()
      } finally {
        release()
        if (this.clientLanes.get(clientId) === chained) this.clientLanes.delete(clientId)
      }
    })()
  }
}
