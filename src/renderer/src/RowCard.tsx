import { useEffect, useState } from 'react'
import type { UiCommand } from '../../shared/types'
import { IconCheck, IconLink, IconMoon } from './icons'
import { paintRoot } from './tint'

const api = window.cooper

type Card = Extract<UiCommand, { type: 'row-card' }>

function hostOf(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname.replace(/^www\./, '') || u.protocol.replace(/:$/, '')
  } catch {
    return url
  }
}

/**
 * The card beside a hovered page row: quick actions for that page, icons only.
 * Lives in its own small view so it can sit over the page.
 */
export function RowCard() {
  const [card, setCard] = useState<Card | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'row-card-hide') setLeaving(true)
        if (c.type !== 'row-card') return
        paintRoot(c.hue, c.colorway, c.vivid)
        document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
        document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
        setLeaving(false)
        setCard(c)
      }),
    []
  )

  const nodeId = card?.nodeId
  useEffect(() => setCopied(false), [nodeId])
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(t)
  }, [copied])

  if (!card) return null
  const title = card.title || hostOf(card.url)
  return (
    <div className="row-card-view">
      <div
        // A new seq re-mounts the card, which runs its entrance; moving between rows keeps it.
        key={card.seq}
        className="row-card"
        data-leaving={leaving || undefined}
        role="dialog"
        aria-label={title}
        onPointerEnter={() => api.rowCardHover(true)}
        onPointerLeave={() => api.rowCardHover(false)}
      >
        <div className="row-card-acts">
          <button
            className="row-card-act"
            aria-label={card.live ? 'Unload page' : 'Page is unloaded'}
            data-tip={card.live ? 'Unload page' : 'Unloaded'}
            aria-pressed={!card.live}
            disabled={!card.live}
            onClick={() => api.rowCardAct('sleep')}
          >
            <IconMoon size={14} aria-hidden />
          </button>
          <button
            className="row-card-act"
            aria-label={copied ? 'Copied' : 'Copy link'}
            data-tip={copied ? 'Copied' : 'Copy link'}
            data-done={copied || undefined}
            onClick={() => {
              api.rowCardAct('copy')
              setCopied(true)
            }}
          >
            {copied ? <IconCheck size={14} aria-hidden /> : <IconLink size={14} aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  )
}
