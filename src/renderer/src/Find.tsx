import { IconChevronDown, IconChevronUp, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { hasPrimaryMod, isMac } from '../../shared/platform'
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
          if (e.key.toLowerCase() === 'g' && hasPrimaryMod(e)) {
            e.preventDefault()
            step(!e.shiftKey)
          }
        }}
      />
      <span className="findbar-count" aria-live="polite">
        {text && result ? (result.total ? `${result.active} of ${result.total}` : 'No matches') : ''}
      </span>
      <button
        className="icon-btn"
        aria-label={`Previous match (${isMac() ? '⇧↵' : 'Shift+Enter'})`}
        title={`Previous  ${isMac() ? '⇧↵' : 'Shift+Enter'}`}
        onClick={() => step(false)}
      >
        <Chevron up />
      </button>
      <button
        className="icon-btn"
        aria-label={`Next match (${isMac() ? '↵' : 'Enter'})`}
        title={`Next  ${isMac() ? '↵' : 'Enter'}`}
        onClick={() => step(true)}
      >
        <Chevron />
      </button>
      <button className="icon-btn" aria-label="Close (esc)" title="Close  esc" onClick={() => api.closeFind()}>
        <IconX size={14} stroke={1.75} aria-hidden />
      </button>
    </div>
  )
}

function Chevron({ up }: { up?: boolean }) {
  return up ? <IconChevronUp size={14} stroke={1.75} aria-hidden /> : <IconChevronDown size={14} stroke={1.75} aria-hidden />
}
