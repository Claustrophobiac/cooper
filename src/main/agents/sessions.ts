import type { AgentClient } from '../../shared/agent-protocol'
import { AgentError } from './server'

export interface AgentSessionInfo {
  id: string
  name: string
  approvedProfiles: string[]
  approvedOrigins: string[]
  lastSeenAt: number
}

export interface AgentActivityEntry {
  id: number
  timestamp: number
  clientId: string
  clientName: string
  command: string
  outcome: 'allowed' | 'denied' | 'error'
  detail?: string
}

const MAX_ACTIVITY = 30

// Serializes conflicting workspace operations, isolates per-agent browser lanes,
// tracks per-client approvals & recent activity, and prevents stacked prompts.
export class AgentCoordinator {
  private sessions = new Map<string, Omit<AgentSessionInfo, 'approvedOrigins'>>()
  private approvedOrigins = new Map<string, Set<string>>()
  private activity: AgentActivityEntry[] = []
  private activitySeq = 0
  private workspaceTail: Promise<void> = Promise.resolve()
  private clientLanes = new Map<string, Promise<void>>()
  private prompting = false

  touch(client: AgentClient): AgentSessionInfo {
    const existing = this.sessions.get(client.id)
    if (existing) {
      existing.lastSeenAt = Date.now()
      if (client.name && client.name !== 'Local tool') existing.name = client.name
      return this.snapshotSession(existing)
    }
    const created = {
      id: client.id,
      name: client.name || 'Local tool',
      approvedProfiles: [],
      lastSeenAt: Date.now()
    }
    this.sessions.set(client.id, created)
    return this.snapshotSession(created)
  }

  private snapshotSession(s: Omit<AgentSessionInfo, 'approvedOrigins'>): AgentSessionInfo {
    const origins = [...(this.approvedOrigins.get(s.id) ?? [])]
      .map(key => key.slice(key.indexOf('::') + 2))
    return { ...s, approvedProfiles: [...s.approvedProfiles], approvedOrigins: [...new Set(origins)] }
  }

  /** Workspace access is granted one profile at a time. */
  isProfileApproved(clientId: string, profileId: string): boolean {
    return this.sessions.get(clientId)?.approvedProfiles.includes(profileId) ?? false
  }

  /** Isolated tabs never touch a profile, so approval in any profile covers them. */
  isBrowserApproved(clientId: string): boolean {
    return (this.sessions.get(clientId)?.approvedProfiles.length ?? 0) > 0
  }

  /**
   * Approving one signed-in site covers working in that tab, which can't leave the site.
   * It never covers opening signed-out tabs, which can go anywhere.
   */
  mayRunBrowserCommand(clientId: string, command: string): boolean {
    return this.isBrowserApproved(clientId) || (command !== 'browser.open' && this.hasAnyOriginApproved(clientId))
  }

  approveProfile(clientId: string, profileId: string): void {
    const s = this.sessions.get(clientId)
    if (s && !s.approvedProfiles.includes(profileId)) s.approvedProfiles.push(profileId)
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

  recordActivity(
    client: AgentClient,
    command: string,
    outcome: AgentActivityEntry['outcome'],
    detail?: string
  ): void {
    const cleanedDetail = detail
      ? detail.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 120)
      : undefined
    this.activity.unshift({
      id: ++this.activitySeq,
      timestamp: Date.now(),
      clientId: client.id,
      clientName: client.name || 'Local tool',
      command,
      outcome,
      ...(cleanedDetail ? { detail: cleanedDetail } : {})
    })
    if (this.activity.length > MAX_ACTIVITY) this.activity.length = MAX_ACTIVITY
  }

  listActivity(): AgentActivityEntry[] {
    return this.activity.map(e => ({ ...e }))
  }

  listSessions(): AgentSessionInfo[] {
    return [...this.sessions.values()].map(s => this.snapshotSession(s))
  }

  revokeClient(clientId: string): void {
    this.sessions.delete(clientId)
    this.approvedOrigins.delete(clientId)
    this.clientLanes.delete(clientId)
  }

  clear(): void {
    this.sessions.clear()
    this.approvedOrigins.clear()
    this.activity = []
    this.clientLanes.clear()
  }

  /** Called whenever an approval prompt opens or closes. */
  onPromptChange?: (open: boolean) => void

  get isPrompting(): boolean {
    return this.prompting
  }

  async withApprovalPrompt<T>(fn: () => Promise<T>): Promise<T> {
    if (this.prompting) throw new AgentError('Approval already pending')
    this.prompting = true
    this.onPromptChange?.(true)
    try {
      return await fn()
    } finally {
      this.prompting = false
      this.onPromptChange?.(false)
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
