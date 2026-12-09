import { useEffect, useRef, useState } from 'react'
import type { FindResult } from '../../shared/types'

const api = window.cooper

/** ⌘F bar, rendered in its own small view over the page's top-right corner. */
export function FindBar() {
  const [text, setText] = useState('')
  const [result, setResult] = useState<FindResult | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'find-open') {
          setText(c.text)
          setResult(null)
          requestAnimationFrame(() => {
            input.current?.focus()
            input.current?.select()
          })
          if (c.text) void api.find(c.text, { forward: true, newSearch: true })
        }
        if (c.type === 'find-result') setResult(c.result)
      }),
    []
  )

  const step = (forward: boolean) => text && void api.find(text, { forward, newSearch: false })

  return (
    <div className="findbar" role="search">
      <input
        ref={input}
        autoFocus
        className="findbar-input"
        placeholder="Find in page"
        value={text}
        spellCheck={false}
        aria-label="Find in page"
        onChange={(e) => {
          setText(e.target.value)
          void api.find(e.target.value, { forward: true, newSearch: true })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            step(!e.shiftKey)
          }
          if (e.key === 'Escape') void api.closeFind()
          if (e.key === 'g' && e.metaKey) {
            e.preventDefault()
            step(!e.shiftKey)
          }
        }}
      />
      <span className="findbar-count" aria-live="polite">
        {text && result ? (result.total ? `${result.active} of ${result.total}` : 'No matches') : ''}
      </span>
      <button className="icon-btn" aria-label="Previous match (⇧↵)" title="Previous  ⇧↵" onClick={() => step(false)}>
        <Chevron up />
      </button>
      <button className="icon-btn" aria-label="Next match (↵)" title="Next  ↵" onClick={() => step(true)}>
        <Chevron />
      </button>
      <button className="icon-btn" aria-label="Close (esc)" title="Close  esc" onClick={() => api.closeFind()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ transform: up ? 'rotate(180deg)' : undefined }}>
      <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
