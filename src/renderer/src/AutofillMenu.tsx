import { useEffect, useRef, useState } from 'react'
import type { AutofillMenuItem, UiCommand } from '../../shared/types'
import { IconKey, IconLock, IconMail, IconWand } from './icons'
import { paintRoot } from './tint'
import './passwords.css'

type MenuState = Extract<UiCommand, { type: 'autofill-menu' }>

function ItemIcon({ kind }: { kind: AutofillMenuItem['kind'] }) {
  switch (kind) {
    case 'unlock':
      return <IconLock size={15} />
    case 'generate':
      return <IconWand size={15} />
    case 'contact':
      return <IconMail size={15} />
    default:
      return <IconKey size={15} />
  }
}

export function AutofillMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      window.cooper.onCommand((c) => {
        if (c.type === 'autofill-menu-hide') {
          setMenu(null)
          return
        }
        if (c.type !== 'autofill-menu') return
        paintRoot(c.hue, c.colorway, c.vivid)
        document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
        document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
        setMenu(c)
      }),
    []
  )

  useEffect(() => {
    if (!menu || menu.selected < 0) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${menu.selected}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [menu?.request, menu?.selected])

  if (!menu || menu.items.length === 0) return null

  return (
    <div className="autofill-popover" role="listbox" aria-label="Autofill suggestions" ref={listRef}>
      {menu.items.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          role="option"
          data-index={idx}
          aria-selected={menu.selected === idx}
          className={`autofill-item${menu.selected === idx ? ' selected' : ''}`}
          onMouseDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            window.cooper.chooseAutofill(menu.request, item.id)
          }}
        >
          <span className="autofill-icon">
            <ItemIcon kind={item.kind} />
          </span>
          <span className="autofill-text">
            <span className="autofill-title">{item.title}</span>
            {item.subtitle && <span className="autofill-sub">{item.subtitle}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
