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

  start(engine: PathEngine, active: RecentTab | null, visible = 4): TabCycle | null {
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
    return new TabCycle(tabs, index, profile, visible)
  }
}

/** How many whole cards the strip holds. Matches .tab-strip in the renderer's styles.css. */
export function cardsThatFit(windowWidth: number): number {
  return Math.max(1, Math.floor((Math.min(1040, windowWidth - 48) - 26) / 238))
}

/** The snapshot stays fixed until release. Only the committed target becomes a visit. */
export class TabCycle {
  private static nextSession = 0
  readonly session = ++TabCycle.nextSession
  /** The first whole card in view. */
  start = 0

  constructor(readonly tabs: RecentTab[], public index: number, readonly profile: string, readonly visible: number) {}

  /** One card further on each side: they peek in at the edges and slide into view. */
  get first(): number {
    return Math.max(0, this.start - 1)
  }

  get shownTabs(): RecentTab[] {
    return this.tabs.slice(this.first, this.start + this.visible + 1)
  }

  // Keep the strip still under the pointer. Only stepping moves it.
  pointAt(index: number): boolean {
    if (!Number.isInteger(index) || index < this.first || index >= this.first + this.shownTabs.length) return false
    this.index = index
    return true
  }

  step(direction: 1 | -1): RecentTab {
    const count = this.tabs.length
    const from = this.index < 0 && direction < 0 ? 0 : this.index
    this.index = (from + direction + count) % count
    // Move only when the selection nears an edge, leaving a card of context beside it where there's room.
    const margin = this.visible > 2 ? 1 : 0
    const furthest = Math.max(0, count - this.visible)
    this.start = Math.min(furthest, Math.max(0, this.index - this.visible + 1 + margin, Math.min(this.start, this.index - margin)))
    return this.tabs[this.index]
  }
}
