import type React from 'react'
import type { Colorway } from '../../shared/settings'

/**
 * A tiny drawing of the browser: the sidebar in the space's tint, the page
 * beside it. `scheme` picks light or dark colors, or "current" to follow the
 * app's own. `half` cuts it on a slant, so Auto can lay dark over light.
 */
export function ThumbDrawing({
  scheme,
  half,
  flush,
  tint,
  hue,
  colorway
}: {
  scheme: 'light' | 'dark' | 'current'
  half?: boolean
  flush?: boolean
  /** Draw it in this colorway instead of the current one. */
  tint?: number
  /** Draw it in this hue instead of the current one (graphite's fixed gray). */
  hue?: number
  /** Draw it as this colorway (so Mono previews stay pure white/black and others don't inherit Mono). */
  colorway?: Colorway
}) {
  return (
    <span
      className={`thumb-drawing thumb-scheme-${scheme}`}
      style={
        tint === undefined && hue === undefined
          ? undefined
          : ({ '--tint': tint, '--h': hue } as React.CSSProperties)
      }
      data-colorway={colorway}
      data-half={half || undefined}
      data-flush={flush || undefined}
    >
      <span className="thumb-side">
        <span />
        <span />
        <span />
      </span>
      <span className="thumb-page">
        <span />
        <span />
      </span>
    </span>
  )
}
