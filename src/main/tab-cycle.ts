import type { PathEngine } from './paths'

export interface RecentTab {
  kind: 'node' | 'pin'
  targetId: string
}

export function tabProfile(engine: PathEngine, tab: RecentTab): string | undefined {
  if (tab.kind === 'pin') return engine.pins.get(tab.targetId)?.spaceId
  const node = engine.node(tab.targetId)
  return node && engine.paths.get(node.pathId)?.spaceId
}

/** Keep visit order independent of the live view cache. Unloading a page is not closing it. */
export class RecentTabs {
  private visits = new Map<string, RecentTab>()

  constructor(engine: PathEngine) {
    const visited = [...engine.nodes.values()].filter(n => n.lastVisitedAt > 0)
    for (const node of visited.sort((a, b) => a.lastVisitedAt - b.lastVisitedAt)) {
      this.visit('node', node.id)
    }
  }

  visit(kind: RecentTab['kind'], targetId: string): void {
    const key = kind + ':' + targetId
    this.visits.delete(key)
    this.visits.set(key, { kind, targetId })
  }

  start(engine: PathEngine, active: RecentTab | null): TabCycle | null {
    const profile = engine.activeSpace.id
    const tabs: RecentTab[] = []
    for (const [key, tab] of this.visits) {
      const owner = tabProfile(engine, tab)
      if (!owner) this.visits.delete(key)
      else if (owner === profile) tabs.push(tab)
    }
    tabs.reverse()
    const index = tabs.findIndex(t => t.kind === active?.kind && t.targetId === active.targetId)
    if (!tabs.length || (index >= 0 && tabs.length === 1)) return null
    return new TabCycle(tabs, index, profile)
  }
}

const VISIBLE_ROWS = 5

/** The snapshot stays fixed until release. Only the committed target becomes a visit. */
export class TabCycle {
  private static nextSession = 0
  readonly session = ++TabCycle.nextSession
  start = 0

  get visibleTabs(): RecentTab[] {
    return this.tabs.slice(this.start, this.start + VISIBLE_ROWS)
  }

  // Keep the window stationary under the pointer. Only stepping recenters it.
  pointAt(index: number): boolean {
    const end = Math.min(this.start + VISIBLE_ROWS, this.tabs.length)
    if (!Number.isInteger(index) || index < this.start || index >= end) return false
    this.index = index
    return true
  }

  constructor(readonly tabs: RecentTab[], public index: number, readonly profile: string) {}

  step(direction: 1 | -1): RecentTab {
    const count = this.tabs.length
    const from = this.index < 0 && direction < 0 ? 0 : this.index
    this.index = (from + direction + count) % count
    this.start = Math.max(0, Math.min(this.index - Math.floor(VISIBLE_ROWS / 2), count - VISIBLE_ROWS))
    return this.tabs[this.index]
  }
}
