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
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 5.5h8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" fill="none" />
        </svg>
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
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M3.2 1.5h4.3a1 1 0 0 1 1 1v4.3"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
              fill="none"
            />
            <rect x="1.5" y="3.2" width="5.3" height="5.3" rx="0.9" stroke="currentColor" strokeWidth="1" fill="none" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect x="1.5" y="1.5" width="7" height="7" rx="1" stroke="currentColor" strokeWidth="1" fill="none" />
          </svg>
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
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1.8 1.8l6.4 6.4M8.2 1.8l-6.4 6.4" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" fill="none" />
        </svg>
      </button>
    </div>
  )
}
