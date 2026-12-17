import type React from 'react'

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
  hue
}: {
  scheme: 'light' | 'dark' | 'current'
  half?: boolean
  flush?: boolean
  /** Draw it in this colorway instead of the current one. */
  tint?: number
  /** Draw it in this hue instead of the current one (graphite's fixed gray). */
  hue?: number
}) {
  return (
    <span
      className={`thumb-drawing thumb-scheme-${scheme}`}
      style={
        tint === undefined && hue === undefined
          ? undefined
          : ({ '--tint': tint, '--h': hue } as React.CSSProperties)
      }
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
