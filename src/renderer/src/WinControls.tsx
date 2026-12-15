import { IconMinimize, IconRestoreWindow, IconMaximizeWindow, IconCloseWindow } from './icons'
import { useEffect, useRef, useState } from 'react'
import { paintRoot } from './tint'

const api = window.cooper

/**
 * Compact Windows caption buttons (minimize, maximize/restore, close), mounted
 * in their own overlay view only while the cursor activates the top-right edge.
 * Unmounting when hidden ensures web content in the top-right corner is never
 * shadowed by an invisible native close target.
 */
export function WinControls() {
  const [maximized, setMaximized] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'win-controls') return
        setMaximized(c.maximized)
        paintRoot(c.hue, c.colorway, c.vivid)
        document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
        document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
        if (!c.animate || c.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        barRef.current?.animate(
          [
            { opacity: 0, transform: 'translateY(-4px)' },
            { opacity: 1, transform: 'none' }
          ],
          { duration: 95, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
        )
      }),
    []
  )

  const keepFocus = (e: React.MouseEvent) => e.preventDefault()

  return (
    <div ref={barRef} className="win-controls" role="group" aria-label="Window controls">
      <button
        type="button"
        className="win-control-btn"
        aria-label="Minimize"
        title="Minimize"
        onMouseDown={keepFocus}
        onClick={() => void api.windowControl('minimize')}
      >
        <IconMinimize size={12} />
      </button>
      <button
        type="button"
        className="win-control-btn"
        aria-label={maximized ? 'Restore' : 'Maximize'}
        title={maximized ? 'Restore' : 'Maximize'}
        onMouseDown={keepFocus}
        onClick={() => void api.windowControl('maximize')}
      >
        {maximized ? (
          <IconRestoreWindow size={12} />
        ) : (
          <IconMaximizeWindow size={12} />
        )}
      </button>
      <button
        type="button"
        className="win-control-btn win-control-close"
        aria-label="Close"
        title="Close"
        onMouseDown={keepFocus}
        onClick={() => void api.windowControl('close')}
      >
        <IconCloseWindow size={12} />
      </button>
    </div>
  )
}
