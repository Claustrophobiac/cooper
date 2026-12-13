import type { Rectangle } from 'electron'

export const minimumSize = { minWidth: 640, minHeight: 400 }

export function restoreWindowState(raw: string | null, workAreas: Rectangle[]) {
  // The primary work area comes first, for first launch and disconnected displays.
  let saved: (Rectangle & { maximized?: boolean }) | undefined
  try {
    const value = raw && JSON.parse(raw)
    if (value && [value.x, value.y, value.width, value.height].every(Number.isSafeInteger)
      && value.width > 0 && value.height > 0) saved = value
  } catch {
    // Ignore damaged metadata.
  }

  const overlap = (area: Rectangle) => {
    if (!saved) return 0
    const w = Math.min(area.x + area.width, saved.x + saved.width) - Math.max(area.x, saved.x)
    const h = Math.min(area.y + area.height, saved.y + saved.height) - Math.max(area.y, saved.y)
    return Math.max(0, w) * Math.max(0, h)
  }
  const area = workAreas.reduce((best, next) => overlap(next) > overlap(best) ? next : best)
  const width = Math.max(minimumSize.minWidth, Math.min(saved?.width ?? 1280, area.width))
  const height = Math.max(minimumSize.minHeight, Math.min(saved?.height ?? 820, area.height))
  const position = saved && overlap(area) > 0
    ? {
        x: Math.max(area.x, Math.min(saved.x, area.x + area.width - width)),
        y: Math.max(area.y, Math.min(saved.y, area.y + area.height - height))
      }
    : {
        x: area.x + Math.max(0, Math.floor((area.width - width) / 2)),
        y: area.y + Math.max(0, Math.floor((area.height - height) / 2))
      }
  return { bounds: { ...position, width, height }, maximized: saved?.maximized === true }
}
