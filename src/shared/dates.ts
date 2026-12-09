const DAY = 24 * 60 * 60 * 1000

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Sidebar header for a trail last used at `ts`. */
export function dateBucket(ts: number, now = Date.now()): string {
  const today = startOfDay(now)
  if (ts >= today) return 'Today'
  if (ts >= today - DAY) return 'Yesterday'
  if (ts >= today - 7 * DAY) return 'Previous 7 Days'
  if (ts >= today - 30 * DAY) return 'Previous 30 Days'
  const d = new Date(ts)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString(undefined, sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
}
