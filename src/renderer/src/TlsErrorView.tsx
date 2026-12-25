import { useEffect, useState } from 'react'
import type { UiCommand } from '../../shared/types'
import { IconShield } from './icons'
import { paintRoot } from './tint'

type TlsState = Extract<UiCommand, { type: 'tls-error' }>

export function TlsErrorView() {
  const [state, setState] = useState<TlsState | null>(null)

  useEffect(
    () =>
      window.cooper.onCommand((c) => {
        if (c.type === 'tls-error-hide') {
          setState(null)
          return
        }
        if (c.type !== 'tls-error') return
        paintRoot(c.hue, c.colorway, c.vivid)
        document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
        document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
        setState(c)
      }),
    []
  )

  if (!state) return null

  return (
    <div
      style={{
        height: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: 'inherit'
      }}
    >
      <main
        style={{
          maxWidth: 500,
          width: '100%',
          padding: 26,
          borderRadius: 'var(--radius-xl)',
          background: 'var(--surface-card)',
          boxShadow: 'var(--popover-shadow)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            alignSelf: 'flex-start',
            padding: '4px 10px',
            borderRadius: 'var(--radius-full)',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--danger)',
            background: 'oklch(from var(--danger) l c h / 0.12)'
          }}
        >
          <IconShield size={14} />
          HTTPS Security Warning
        </div>
        <h1 style={{ margin: 0, fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1.25 }}>
          {state.title}
        </h1>
        <p style={{ margin: 0, fontSize: 'var(--text-md)', color: 'var(--muted)', lineHeight: 1.5 }}>
          {state.summary}
        </p>
        <div
          style={{
            fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
            fontSize: 'var(--text-sm)',
            padding: '8px 10px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--input-bg)',
            wordBreak: 'break-all'
          }}
        >
          {state.host}
        </div>
        <div style={{ fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', fontSize: 'var(--text-xs)', color: 'var(--faint)' }}>
          {state.codeLabel}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
          {state.canGoBack && (
            <button
              type="button"
              className="settings-btn primary"
              onClick={() => window.cooper.tlsErrorAction('back')}
            >
              Go Back
            </button>
          )}
          <button
            type="button"
            className="settings-btn"
            onClick={() => window.cooper.tlsErrorAction('retry')}
          >
            Try Again
          </button>
          {state.canContinueHttp && (
            <button
              type="button"
              className="settings-btn"
              style={{ marginLeft: 'auto', color: 'var(--warning-text)' }}
              onClick={() => window.cooper.tlsErrorAction('continue-http')}
            >
              Continue to unencrypted HTTP
            </button>
          )}
        </div>
      </main>
    </div>
  )
}
