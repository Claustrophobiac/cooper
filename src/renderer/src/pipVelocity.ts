// Screen coordinates stay stable as the native window moves under the pointer.
type Sample = Pick<PointerEvent, 'timeStamp' | 'screenX' | 'screenY'>

export function pipVelocityTracker(start: Sample) {
  const points: Sample[] = [start]

  function add(p: Sample) {
    const last = points.at(-1)!
    if (p.timeStamp < last.timeStamp || (p.screenX === last.screenX && p.screenY === last.screenY)) return
    if (p.timeStamp === last.timeStamp) points.pop()
    points.push(p)
    while (p.timeStamp - points[0].timeStamp > 100) points.shift()
  }

  function release(p: Sample) {
    add(p)
    const last = points.at(-1)!
    const span = last.timeStamp - points[0].timeStamp
    if (p.timeStamp - last.timeStamp >= 40 || span < 4) return [0, 0]

    // Fit position = a + b*t + c*t² with t=0 at release. Centering
    // removes the intercept, leaving two equations for b (px/ms) and c.
    const times = points.map(s => s.timeStamp - last.timeStamp)
    const mean = times.reduce((sum, t) => sum + t, 0) / times.length
    const meanSquare = times.reduce((sum, t) => sum + t * t, 0) / times.length
    function slope(axis: 'screenX' | 'screenY') {
      const average = (last[axis] - points[0][axis]) / span
      if (points.length < 3 || span < 8) return average
      let aa = 0, ab = 0, bb = 0, ax = 0, bx = 0
      times.forEach((t, i) => {
        const a = t - mean
        const b = t * t - meanSquare
        const x = points[i][axis] - last[axis]
        aa += a * a
        ab += a * b
        bb += b * b
        ax += a * x
        bx += b * x
      })
      const det = aa * bb - ab*ab
      return det > 1e-9 ? (ax * bb - bx * ab) / det : average
    }
    return [slope('screenX'), slope('screenY')].map(v => Math.max(-12, Math.min(12, v)))
  }

  return { add, release }
}
