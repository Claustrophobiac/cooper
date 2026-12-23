import { DEFAULT_SETTINGS, type Colorway } from '../../shared/settings'
import { colorwayTint } from '../../shared/tint'

export * from '../../shared/tint'

/**
 * Tints this window: the profile's hue, at its own vividness times the
 * colorway's. Only chroma scales, so text contrast holds in every case.
 */
export function paintRoot(hue: number, colorway: Colorway = DEFAULT_SETTINGS.colorway, vivid = 1): void {
  const root = document.documentElement
  const t = colorwayTint(hue, colorway, vivid)
  root.style.setProperty('--h', String(t.hue))
  root.style.setProperty('--tint', String(t.tint))
  root.setAttribute('data-colorway', colorway)
}
