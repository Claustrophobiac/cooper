import type { WebContents } from 'electron'
import type { Settings } from '../shared/settings'
import type { Pin } from '../shared/types'
import { isAuthUrl } from './detour'

export interface PinUsage {
  score?: number
  last?: number
  keep?: boolean
  unloaded?: boolean
}

export function weight(usage: PinUsage | undefined, now: number): number {
  if (!usage?.last) return 0
  return (usage.score ?? 0) * 2 ** (-Math.max(0, now - usage.last) / (7 * 86400_000))
}

/** By default only the pin being pointed at loads early: guessing costs a whole page each. */
export function hoverOnly(settings: Pick<Settings, 'pinPreload' | 'memoryMode'>): boolean {
  return settings.pinPreload === 'smart' && settings.memoryMode === 'balanced'
}

export function budget(settings: Pick<Settings, 'pinPreload' | 'memoryMode'>, gib: number, battery: boolean) {
  if (settings.pinPreload === 'off' || settings.memoryMode === 'saver') return 0
  if (settings.pinPreload === 'always') return Infinity
  if (hoverOnly(settings)) return 1
  const tier = gib <= 8 ? 0 : gib <= 16 ? 1 : gib <= 24 ? 2 : 3
  const max = [2, 3, 4, 6][tier]
  return battery ? Math.floor(max / 2) : max
}

export function eligible(url: string, hosts: string[]) {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password &&
      !isAuthUrl(url, hosts) && !/(?:logout|sign[-_]?out|unsubscribe|password|token|secret|signature|api_key|sessionid|checkout|payment)/i.test(decodeURIComponent(url))
  } catch { return false }
}

export function rankedPins(pins: Pin[], usage: Map<string, PinUsage>, hover: string | null, now: number) {
  return pins.filter(p => !usage.get(p.id)?.unloaded).sort((a, b) =>
    Number(!!usage.get(b.id)?.keep) - Number(!!usage.get(a.id)?.keep) ||
    Number(b.id === hover) - Number(a.id === hover) ||
    weight(usage.get(b.id), now) - weight(usage.get(a.id), now) || a.order - b.order)
}

// Session hooks are shared with ordinary tabs. Only speculative contents are gated.
export const speculative = new WeakMap<WebContents, () => void>()
