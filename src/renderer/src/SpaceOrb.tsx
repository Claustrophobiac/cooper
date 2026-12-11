import { oklchToSrgb } from './tint'

/**
 * A space's symbol: a small lit sphere in the space's hue.
 *
 * Rendered once per hue into a shared 96px 2D canvas ImageData (no WebGL context
 * overhead or GPU readback) and cached as a data URL so rows only show an <img>.
 */

const SIZE = 96
const cache = new Map<number, string>()
let canvas: HTMLCanvasElement | null = null
let ctx2d: CanvasRenderingContext2D | null = null
let imgData: ImageData | null = null

// Normalized top-left light vector matching normalize(vec3(-0.55, 0.65, 0.75)).
const L_LEN = Math.hypot(-0.55, 0.65, 0.75)
const LX = -0.55 / L_LEN
const LY = 0.65 / L_LEN
const LZ = 0.75 / L_LEN

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** The orb for a hue as an image URL, or null when 2D canvas isn't available. */
function orb(hue: number): string | null {
  const hit = cache.get(hue)
  if (hit) return hit
  if (!ctx2d) {
    canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    ctx2d = canvas.getContext('2d')
    if (!ctx2d) return null
    imgData = ctx2d.createImageData(SIZE, SIZE)
  }
  const data = imgData!.data
  const base = oklchToSrgb(0.68, 0.15, hue)
  const deep = oklchToSrgb(0.38, 0.12, hue + 25)
  const light = oklchToSrgb(0.88, 0.1, hue - 30)
  const seed = hue * 0.37
  const seed2 = seed * 1.37

  let ptr = 0
  for (let iy = 0; iy < SIZE; iy++) {
    // Flip Y so +1 is at the top (matching WebGL clip space).
    const py = 1 - ((iy + 0.5) / SIZE) * 2
    for (let ix = 0; ix < SIZE; ix++) {
      const px = ((ix + 0.5) / SIZE) * 2 - 1
      const r = Math.hypot(px, py)
      const a = smoothstep(1.0, 0.95, r)
      if (a <= 0) {
        data[ptr] = 0
        data[ptr + 1] = 0
        data[ptr + 2] = 0
        data[ptr + 3] = 0
        ptr += 4
        continue
      }
      const nz = Math.sqrt(Math.max(0, 1 - r * r))
      // A slow marble swirl, different for every hue.
      const s = Math.sin(3.1 * px + 2.3 * py + seed) * Math.cos(2.7 * py - 1.9 * px + seed2)
      const mixBody = 0.5 + 0.35 * s
      const br = base[0] + (light[0] - base[0]) * mixBody
      const bg = base[1] + (light[1] - base[1]) * mixBody
      const bb = base[2] + (light[2] - base[2]) * mixBody

      const dotNL = px * LX + py * LY + nz * LZ
      const diff = dotNL < 0 ? 0 : dotNL > 1 ? 1 : dotNL
      const mixDiff = 0.3 + 0.7 * diff

      // reflect(-L, n).z = 2 * dot(n, L) * n.z - L.z
      const reflZ = 2 * dotNL * nz - LZ
      const spec = reflZ > 0 ? Math.pow(reflZ, 28) * 0.6 : 0
      const rim = Math.pow(1 - nz, 3) * 0.35

      const cr = deep[0] + (br - deep[0]) * mixDiff + spec + light[0] * rim
      const cg = deep[1] + (bg - deep[1]) * mixDiff + spec + light[1] * rim
      const cb = deep[2] + (bb - deep[2]) * mixDiff + spec + light[2] * rim

      data[ptr] = Math.round(Math.min(1, Math.max(0, cr)) * 255)
      data[ptr + 1] = Math.round(Math.min(1, Math.max(0, cg)) * 255)
      data[ptr + 2] = Math.round(Math.min(1, Math.max(0, cb)) * 255)
      data[ptr + 3] = Math.round(a * 255)
      ptr += 4
    }
  }
  ctx2d.putImageData(imgData!, 0, 0)
  const url = canvas!.toDataURL()
  cache.set(hue, url)
  return url
}

export function SpaceOrb({ hue }: { hue: number }): React.JSX.Element {
  const src = orb(hue)
  if (src) return <img className="space-orb" src={src} alt="" draggable={false} />
  // Fallback: a flat disc in the same hue.
  return <span className="space-orb" style={{ background: `oklch(0.62 0.12 ${hue})`, borderRadius: '50%' }} />
}
