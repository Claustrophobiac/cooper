import { DEFAULT_SETTINGS, type Colorway } from '../../shared/settings'

/** How much each colorway scales the tint's chroma. */
export const COLORWAY_TINT: Record<Colorway, number> = { soft: 0.3, vivid: 1, graphite: 0.08 }

/** Graphite ignores each space's hue: the beta icon's cool gray, leaning faintly blue-violet. */
export const GRAPHITE_HUE = 285

/** The colorways in the order they're offered, with how each one's preview is drawn. */
export const COLORWAY_CHOICES: readonly { id: Colorway; label: string; tint: number; hue?: number }[] = [
  { id: 'graphite', label: 'Graphite', tint: COLORWAY_TINT.graphite, hue: GRAPHITE_HUE },
  { id: 'soft', label: 'Soft', tint: COLORWAY_TINT.soft },
  { id: 'vivid', label: 'Vivid', tint: COLORWAY_TINT.vivid }
]

/** The hue and tint a colorway actually paints for a space. */
export function colorwayTint(hue: number, colorway: Colorway = DEFAULT_SETTINGS.colorway, vivid = 1): { hue: number; tint: number } {
  return colorway === 'graphite'
    ? { hue: GRAPHITE_HUE, tint: COLORWAY_TINT.graphite }
    : { hue, tint: COLORWAY_TINT[colorway] * vivid }
}

const HUE_NAMES: readonly [below: number, name: string][] = [
  [22, 'Rose'], [55, 'Coral'], [92, 'Amber'], [127, 'Olive'], [168, 'Green'],
  [220, 'Teal'], [272, 'Blue'], [322, 'Violet'], [345, 'Pink'], [360, 'Rose']
]

/** A plain name for a hue, by where it falls on the OKLCH wheel. */
export function hueName(hue: number): string {
  const h = ((hue % 360) + 360) % 360
  return HUE_NAMES.find(([below]) => h < below)![1]
}

/**
 * Tints this window: the profile's hue, at its own vividness times the
 * colorway's. Only chroma scales, so text contrast holds in every case.
 */
export function paintRoot(hue: number, colorway: Colorway = DEFAULT_SETTINGS.colorway, vivid = 1): void {
  const root = document.documentElement
  const t = colorwayTint(hue, colorway, vivid)
  root.style.setProperty('--h', String(t.hue))
  root.style.setProperty('--tint', String(t.tint))
}

export function oklchToLinearRgb(L: number, C: number, H: number): [number, number, number] {
  const h = (H * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

function linearToSrgb(v: number): number {
  const c = Math.min(1, Math.max(0, v))
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
}

/** Converts OKLCH to clamped sRGB channels in 0..1 (pure JS, no canvas/DOM). */
export function oklchToSrgb(L: number, C: number, H: number): [number, number, number] {
  const [r, g, b] = oklchToLinearRgb(L, C, H)
  return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)]
}

/** Converts OKLCH to `#rrggbb` hex without DOM probes or canvas readbacks. */
export function oklchToHex(L: number, C: number, H: number): string {
  const [r, g, b] = oklchToSrgb(L, C, H)
  const h = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

function luminance(c: [number, number, number]): number {
  const [r, g, b] = c.map((v) => Math.min(1, Math.max(0, v)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * WCAG contrast of sidebar text on the sidebar, from the same formulas as
 * --text and --bg in styles.css. Keep the two in step.
 */
export function sidebarTextContrast(hue: number, tint: number, dark: boolean): number {
  const bg = dark ? oklchToLinearRgb(0.255, 0.018 * tint, hue) : oklchToLinearRgb(0.915, 0.055 * tint, hue)
  const fg = dark ? oklchToLinearRgb(0.93, 0.03 * tint, hue) : oklchToLinearRgb(0.27, 0.025 * tint, hue)
  const [x, y] = [luminance(bg), luminance(fg)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
