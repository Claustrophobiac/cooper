import type { TrailEngine } from './trails'

export interface RecentTab {
  kind: 'node' | 'pin'
  targetId: string
}

export function tabProfile(engine: TrailEngine, tab: RecentTab): string | undefined {
  if (tab.kind === 'pin') return engine.pins.get(tab.targetId)?.spaceId
  const node = engine.node(tab.targetId)
  return node && engine.trails.get(node.trailId)?.spaceId
}

/** Keep visit order independent of the live view cache. Unloading a page is not closing it. */
export class RecentTabs {
  private visits = new Map<string, RecentTab>()

  constructor(engine: TrailEngine) {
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

  start(engine: TrailEngine, active: RecentTab | null): TabCycle | null {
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

/** The snapshot stays fixed until release. Only the committed target becomes a visit. */
export class TabCycle {
  constructor(readonly tabs: RecentTab[], public index: number, readonly profile: string) {}

  step(direction: 1 | -1): RecentTab {
    const count = this.tabs.length
    const from = this.index < 0 && direction < 0 ? 0 : this.index
    this.index = (from + direction + count) % count
    return this.tabs[this.index]
  }
}
