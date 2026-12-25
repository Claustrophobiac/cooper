import { useEffect, useState } from 'react'
import type { UiCommand } from '../../shared/types'
import { IconShield } from './icons'
import { paintRoot } from './tint'
import './tls-error.css'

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
    <div className="tls-error">
      <main className="tls-error-card">
        <span className="tls-error-icon">
          <IconShield size={18} />
        </span>
        <h1>{state.title}</h1>
        <p className="tls-error-host">{state.host}</p>
        <p>{state.summary}</p>
        <p className="tls-error-code">{state.codeLabel}</p>
        <div className="tls-error-actions">
          {state.canGoBack ? (
            <button
              type="button"
              className="settings-btn settings-btn-primary"
              onClick={() => window.cooper.tlsErrorAction('back')}
            >
              Go back
            </button>
          ) : (
            state.canClose && (
              <button
                type="button"
                className="settings-btn settings-btn-primary"
                onClick={() => window.cooper.tlsErrorAction('close')}
              >
                Close tab
              </button>
            )
          )}
          <button type="button" className="settings-btn" onClick={() => window.cooper.tlsErrorAction('retry')}>
            Try again
          </button>
          {state.canContinueHttp && (
            <button
              type="button"
              className="settings-btn tls-error-risky"
              onClick={() => window.cooper.tlsErrorAction('continue-http')}
            >
              Continue without encryption
            </button>
          )}
        </div>
      </main>
    </div>
  )
}
