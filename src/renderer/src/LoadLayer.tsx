import { useEffect, useState } from 'react'

/**
 * Loading: a second highlight layer fills across its parent (a path row or
 * the Peek bar) as the page loads, then fades once it's in.
 */
export function LoadLayer({ loading, progress }: { loading: boolean; progress: number | undefined }) {
  const [shown, setShown] = useState(loading)
  const [done, setDone] = useState(false)
  const [p, setP] = useState(progress ?? 0.12)
  useEffect(() => {
    if (loading) {
      setShown(true)
      setDone(false)
      setP(progress ?? 0.12)
      return
    }
    if (!shown) return
    // Finished: run to the end, hold a beat, fade, then go.
    setP(1)
    const fade = setTimeout(() => setDone(true), 250)
    const gone = setTimeout(() => setShown(false), 550)
    return () => {
      clearTimeout(fade)
      clearTimeout(gone)
    }
  }, [loading, progress])
  if (!shown) return null
  return (
    <span
      className="load-layer"
      data-done={done || undefined}
      style={{ clipPath: `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)` }}
      aria-hidden
    />
  )
}
