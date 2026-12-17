import type { LinkPeekStep } from '../shared/types'

// The shell (LinkPeek.tsx) acks each animation step via linkPeekSettled. These are
// only fallbacks for a shell that never answers; normally the ack arrives first.
export const LINK_PEEK_FALLBACK_MS: Record<LinkPeekStep, number> = {
  opened: 500,
  snapshot: 250,
  closed: 400,
  expanded: 500
}

export function peekRect(r: Electron.Rectangle) {
  const marginX = Math.max(28, Math.min(56, Math.round(r.width * 0.055)))
  const marginTop = 52
  const marginBottom = Math.max(24, Math.min(44, Math.round(r.height * 0.045)))
  const width = Math.max(320, r.width - marginX * 2)
  const height = Math.max(240, r.height - marginTop - marginBottom)
  const x = Math.round((r.width - width) / 2)
  return { x, y: marginTop, width, height }
}
