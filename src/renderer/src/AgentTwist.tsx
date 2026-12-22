import { memo, type CSSProperties } from 'react'

type Shape = 'open' | 'closed' | 'dot'
const count = 8

// Positions in the 16px disclosure slot, relative to its center. Only the
// travelling dots use these samples. The resting icon remains the real SVG.
function source(shape: Shape, index: number) {
  if (shape === 'dot') return [0, 0]
  const x = 7 * (index / (count - 1) - .5)
  const y = 2 - Math.abs(x)
  return shape === 'closed' ? [y, -x] : [x, y]
}

function dots(shape: Shape) {
  return Array.from({ length: count }, (_, i) => {
    const angle = 1.5 * Math.PI - 2 * Math.PI * (i + .5) / count
    const x = 5.4 * Math.cos(angle)
    const y = 5.4 * Math.sin(angle)
    const wave = (1 + Math.cos(2 * Math.PI * i / count)) / 2
    const scale = 1.2 * (.84 + .23 * wave)
    // A quarter turn advances each dot two slots. Return to the nearest
    // part of the stroke without reversing the rotation of the ring.
    function pose(t: number, returning: boolean) {
      const [a, b] = source(shape, returning ? (i + count - 2) % count : i)
      const u = 1 - (1 - t) ** 2
      const twist = -180 * (1 - u) * (1 - (1 - t) ** 5)
      const dx = (returning ? b : a) * (1 - u) + x * u
      const dy = (returning ? -a : b) * (1 - u) + y * u
      const size = (shape === 'dot' ? 1.5 : .62) * (1 - u) + scale * u
      return `rotate(${twist + (returning ? 90 : 0)}deg) translate(${dx}px, ${dy}px) scale(${size})`
    }
    const style = {
      '--start': pose(0, false), '--out': pose(.3, false), '--ring': pose(1, false),
      '--turned': pose(1, true), '--back': pose(.3, true), '--end': pose(0, true),
      '--strength': .58 + .42 * wave
    } as CSSProperties
    return <i key={i} style={style} />
  })
}

const shapes = { open: dots('open'), closed: dots('closed'), dot: dots('dot') }

export const AgentTwist = memo(function AgentTwist({ open }: { open?: boolean }) {
  return (
    <span className="agent-twist" aria-hidden="true">
      {shapes[open === undefined ? 'dot' : open ? 'open' : 'closed']}
    </span>
  )
})

/** Background tabs stay open, so the ring turns continuously without folding. */
export function AgentRing() {
  return <span className="agent-twist agent-ring" aria-hidden="true">{shapes.dot}</span>
}
