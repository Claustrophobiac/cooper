import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  IconAdjustmentsFilled, IconAppWindowFilled, IconArrowBackUp, IconArrowForwardUp, IconBookFilled,
  IconBoxMultipleFilled, IconCheck, IconCheckFilled, IconCircleArrowLeftFilled, IconCircleArrowRightFilled,
  IconClipboardFilled, IconClockFilled, IconCode, IconCookieFilled, IconDeviceFloppyFilled, IconDownloadFilled,
  IconEyeFilled, IconFileArrowRightFilled, IconHelpCircleFilled, IconHighlight, IconHourglassFilled,
  IconInfoCircleFilled, IconKeyboardFilled, IconLayoutGridFilled, IconLayoutSidebarFilled, IconMailFilled,
  IconMoodSmileFilled, IconPhotoFilled, IconPictureInPictureFilled, IconPlayerPauseFilled, IconPlayerPlayFilled,
  IconPrinter, IconPuzzleFilled, IconRepeat, IconSelectFilled, IconSettingsFilled, IconShieldFilled,
  IconSparklesFilled, IconTrashFilled, IconVideoFilled, IconVolume, IconWorldFilled,
  IconZoomCodeFilled, IconZoomInFilled, IconZoomOutFilled, IconZoomScanFilled,
  IconChevronDownFilled, IconChevronRightFilled, IconCopyFilled, IconEditFilled,
  IconFolderFilled, IconGiftFilled, IconLinkFilled, IconMoonFilled, IconPencilFilled, IconPinFilled,
  IconPlusFilled, IconSearch, IconStackFilled, IconXFilled
} from '@tabler/icons-react'
import type { PathMenuIcon, PathMenuItem, UiCommand } from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'
import { paintRoot } from './tint'

// Solid paths for commands without a matching filled Tabler glyph.
const icons = {
  pin: IconPinFilled, duplicate: IconCopyFilled, unload: IconMoonFilled, hourglass: IconHourglassFilled,
  copy: IconLinkFilled, edit: IconEditFilled, rename: IconPencilFilled,
  collapse: IconChevronDownFilled, expand: IconChevronRightFilled,
  folder: IconFolderFilled, space: IconStackFilled, close: IconXFilled,
  add: IconPlusFilled, search: IconSearch,
  cookies: IconCookieFilled, settings: IconSettingsFilled, icons: IconLayoutGridFilled,
  ungroup: IconBoxMultipleFilled, peek: IconEyeFilled, image: IconPhotoFilled,
  download: IconDownloadFilled, save: IconDeviceFloppyFilled, paste: IconClipboardFilled,
  select: IconSelectFilled, back: IconCircleArrowLeftFilled, forward: IconCircleArrowRightFilled,
  inspect: IconZoomCodeFilled, extension: IconPuzzleFilled,
  history: IconClockFilled, privacy: IconShieldFilled, zoomIn: IconZoomInFilled,
  zoomOut: IconZoomOutFilled, zoomReset: IconZoomScanFilled, pip: IconPictureInPictureFilled,
  sidebar: IconLayoutSidebarFilled, world: IconWorldFilled, import: IconFileArrowRightFilled,
  help: IconHelpCircleFilled, shortcuts: IconKeyboardFilled, welcome: IconSparklesFilled,
  info: IconInfoCircleFilled, view: IconAppWindowFilled, whatsnew: IconGiftFilled,
  print: IconPrinter, code: IconCode, play: IconPlayerPlayFilled, pause: IconPlayerPauseFilled,
  loop: IconRepeat, controls: IconAdjustmentsFilled, undo: IconArrowBackUp, redo: IconArrowForwardUp,
  delete: IconTrashFilled, mail: IconMailFilled, emoji: IconMoodSmileFilled, lookup: IconBookFilled,
  highlight: IconHighlight, video: IconVideoFilled, audio: IconVolume, spellcheck: IconCheck,
  cut: 'M8.6 8.6a4 4 0 1 0-1.5 1.5L10 13l-2.9 2.1a4 4 0 1 0 1.5 1.5L12 14l8 6h3l-9.3-7.3L23 4h-3l-8 7.2Z M4 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0 M4 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  reload: 'M20 3v8h-8l3.7-3.7A6 6 0 1 0 18 13h3a9 9 0 1 1-3.2-7.8Z',
  reset: 'M10 3 1 11l9 8v-5h3c4 0 7 1.5 9 6 0-8-3-11-12-11Z',
  branch: 'M5 8a3 3 0 1 1 2 0v5q1-2 5-2t5-3a3 3 0 1 1 2 0q-1 5-7 5-4 0-5 3a3 3 0 1 1-2 0Z',
  mute: 'M2 8h4l6-5v18l-6-5H2Z M14 9l1.5-1.5 3 3 3-3L23 9l-3 3 3 3-1.5 1.5-3-3-3 3L14 15l3-3Z',
  unmute: 'M2 8h4l6-5v18l-6-5H2Z M14 8q4 4 0 8l1.5 1.5q5.5-5.5 0-11Z M17 5q7 7 0 14l1.5 1.5q8.5-8.5 0-17Z'
}

type Request = Extract<UiCommand, { type: 'path-menu' }>
type Item = Extract<PathMenuItem, { type: 'item' }>

export function PathMenu() {
  const [request, setRequest] = useState<Request | null>(null)
  useEffect(() => window.cooper.onCommand((c) => {
    if (c.type === 'path-menu-dismiss') setRequest(null)
    if (c.type !== 'path-menu') return
    paintRoot(c.hue, c.colorway, c.vivid)
    document.documentElement.toggleAttribute('data-high-contrast', c.highContrast)
    document.documentElement.toggleAttribute('data-reduce-motion', c.reduceMotion)
    setRequest(c)
  }), [])
  return request && <Menu key={request.request} request={request} />
}

function Menu({ request }: { request: Request }) {
  const layer = useRef<HTMLDivElement>(null)
  const [keyboard, setKeyboard] = useState(false)
  const [path, setPath] = useState<Item[]>([])
  const hoverTimer = useRef<number | undefined>(undefined)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const focusChild = useRef(false)
  const choose = (id?: number) => window.cooper.choosePathMenu(request.request, id)
  const cancelHover = () => window.clearTimeout(hoverTimer.current)

  useLayoutEffect(() => {
    const menu = layer.current!.querySelector<HTMLElement>('[role=menu]')!
    const onBlur = () => window.cooper.choosePathMenu(request.request)
    window.addEventListener('blur', onBlur)
    menu.focus()
    return () => {
      cancelHover()
      window.removeEventListener('blur', onBlur)
    }
  }, [request])

  useLayoutEffect(() => {
    const panels = [...layer.current!.querySelectorAll<HTMLElement>('[role=menu]')]
    function position() {
      const clamp = (value: number, limit: number) => Math.max(8, Math.min(value, limit - 8))
      const menu = panels[0]
      let x = clamp(request.x, innerWidth - menu.offsetWidth)
      const y = clamp(request.y, innerHeight - menu.offsetHeight)
      menu.style.top = y + 'px'
      menu.style.left = x + 'px'
      // Extensions can contribute nested menus. Each panel anchors to its own
      // triggering row, including when a long parent panel has been scrolled.
      for (let i = 1; i < panels.length; i++) {
        const parent = panels[i - 1]
        const child = panels[i]
        const trigger = parent.querySelector<HTMLElement>('[aria-expanded=true]')!
        const gap = 4
        const space = child.offsetWidth + gap
        const roomRight = innerWidth - parent.offsetLeft - parent.offsetWidth
        const left = roomRight < space + 8 && parent.offsetLeft > roomRight
        if (i === 1) {
          x = left ? Math.max(x, space + 8) : Math.min(x, innerWidth - menu.offsetWidth - space - 8)
          menu.style.left = clamp(x, innerWidth - menu.offsetWidth) + 'px'
        }
        const rowY = parent.offsetTop + trigger.offsetTop - parent.scrollTop
        const top = clamp(rowY - 5, innerHeight - child.offsetHeight)
        const childX = parent.offsetLeft + (left ? -space : parent.offsetWidth + gap)
        child.style.left = clamp(childX, innerWidth - child.offsetWidth) + 'px'
        child.style.top = top + 'px'
        child.style.transformOrigin = (left ? 'right ' : 'left ') + (rowY - top + 16) + 'px'
      }
      menu.style.transformOrigin = (request.x - x) + 'px ' + (request.y - y) + 'px'
    }
    position()
    if (focusChild.current) panels.at(-1)?.querySelector<HTMLElement>('button:enabled')?.focus()
    focusChild.current = false
    window.addEventListener('resize', position)
    for (const panel of panels) panel.addEventListener('scroll', position)
    return () => {
      window.removeEventListener('resize', position)
      for (const panel of panels) panel.removeEventListener('scroll', position)
    }
  }, [path, request])

  function closeGroup(depth: number) {
    layer.current?.querySelector<HTMLElement>(`[data-item="${path[depth].id}"]`)?.focus()
    setPath(path.slice(0, depth))
  }

  function panel(items: PathMenuItem[], depth: number, parent?: Item) {
    const group = path[depth]
    const openGroup = (item: Item) => setPath([...path.slice(0, depth), item])
    return (
      <div key={parent?.id ?? 'root'} className="space-menu path-menu" role="menu" tabIndex={-1}
        aria-label={parent?.label ?? request.label ?? 'Context menu'}
        onPointerEnter={cancelHover}
        onPointerMove={(e) => { pointer.current = { x: e.clientX, y: e.clientY } }}
        onPointerLeave={(e) => {
          cancelHover()
          pointer.current = null
          if (!path.length) return
          if (e.relatedTarget instanceof Element && e.relatedTarget.closest('[role=menu]')) return
          const nearby = [...layer.current!.children].some((panel) => {
            if (panel === e.currentTarget) return false
            const bounds = panel.getBoundingClientRect()
            return e.clientX >= bounds.left - 6 && e.clientX <= bounds.right + 6 &&
              e.clientY >= bounds.top - 6 && e.clientY <= bounds.bottom + 6
          })
          if (nearby) hoverTimer.current = window.setTimeout(() => closeGroup(0), 100)
          else closeGroup(0)
        }}
        onKeyDown={(e) => {
          cancelHover()
          const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const last = buttons.length - 1
          if (group && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) setPath(path.slice(0, depth))
          switch (e.key) {
            case 'ArrowDown': buttons[index === last ? 0 : index + 1]?.focus(); break
            case 'ArrowUp': buttons[index <= 0 ? last : index - 1]?.focus(); break
            case 'Home': buttons[0]?.focus(); break
            case 'End': buttons[last]?.focus(); break
            case 'ArrowRight': if (buttons[index]?.hasAttribute('aria-haspopup')) buttons[index].click(); break
            case 'ArrowLeft': if (path.length) closeGroup(path.length - 1); break
            case 'Escape': if (path.length) closeGroup(path.length - 1); else choose(); break
            case 'Tab': choose(); break
            default: return
          }
          setKeyboard(true)
          e.preventDefault()
        }}>
        {items.map((item, i) => {
          if (item.type === 'separator') return <div key={'sep' + i} role="separator" className="space-menu-sep" />
          return (
            <button key={item.id} role={item.check === 'radio' ? 'menuitemradio' : item.check ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={item.check ? !!item.checked : undefined} tabIndex={-1} className="space-option"
              disabled={item.disabled} data-item={item.id} data-icon={item.icon}
              aria-haspopup={item.submenu ? 'menu' : undefined}
              aria-expanded={item.submenu ? group === item : undefined}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'mouse' || item.disabled) return
                cancelHover()
                if (group === item || (!group && !item.submenu)) return
                const activate = () => item.submenu ? openGroup(item) : setPath(path.slice(0, depth))
                // Only defer a switch if the pointer is headed into the flyout.
                const prev = pointer.current
                const rect = e.currentTarget.parentElement?.nextElementSibling?.getBoundingClientRect()
                if (prev && rect && e.clientX !== prev.x) {
                  const edge = prev.x < rect.left ? rect.left : rect.right
                  const travel = (edge - prev.x) / (e.clientX - prev.x)
                  const y = prev.y + (e.clientY - prev.y) * travel
                  if (travel >= 1 && y >= rect.top - 8 && y <= rect.bottom + 8) {
                    hoverTimer.current = window.setTimeout(activate, 180)
                    return
                  }
                }
                if (group || !item.submenu) activate()
                else hoverTimer.current = window.setTimeout(activate, 120)
              }}
              onClick={(e) => {
                cancelHover()
                if (!item.submenu) return choose(item.id)
                if (group === item) e.currentTarget.parentElement?.nextElementSibling?.querySelector<HTMLElement>('button:enabled')?.focus()
                else {
                  focusChild.current = true
                  openGroup(item)
                }
              }}>
              {item.iconImage
                ? <img className="path-menu-img" src={item.iconImage} alt="" aria-hidden="true" />
                : item.icon === 'profile'
                  ? <SpaceOrb hue={item.profileHue ?? request.hue} />
                  : item.icon && <CommandIcon icon={item.icon} />}
              <span>{item.label}</span>
              {item.dot && <span className="path-menu-dot" aria-label="New" />}
              {item.shortcut && <kbd className="path-menu-kbd">{item.shortcut}</kbd>}
              {item.check && item.checked && <IconCheckFilled size={15} />}
              {item.submenu && <IconChevronRightFilled size={14} />}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div ref={layer} className="path-menu-layer" data-keyboard={keyboard || undefined}
      onPointerMove={(e) => {
        // Chromium can keep :focus-visible on a previous row after the mouse moves.
        // Keep Enter and arrow navigation anchored to the row under the pointer.
        if (keyboard) setKeyboard(false)
        const row = (e.target as Element).closest<HTMLButtonElement>('button:enabled')
        const target = row ?? layer.current?.querySelector<HTMLElement>('[role=menu]')
        if (target && target !== document.activeElement) target.focus({ preventScroll: true })
      }}
      onPointerDown={(e) => {
        setKeyboard(false)
        if (e.target === e.currentTarget) choose()
      }} onContextMenu={(e) => e.preventDefault()}>
      {panel(request.items, 0)}
      {path.map((group, i) => panel(group.submenu!, i + 1, group))}
    </div>
  )
}

function CommandIcon({ icon }: { icon: Exclude<PathMenuIcon, 'profile'> }) {
  if (icon === 'folderPlus' || icon === 'spacePlus' || icon === 'folderMinus' || icon === 'spaceMinus') {
    return <DestinationIcon folder={icon.startsWith('folder')} add={icon.endsWith('Plus')} />
  }
  const Icon = icons[icon]
  return typeof Icon === 'string'
    ? <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={Icon} fillRule="evenodd" /></svg>
    : <Icon size={17} />
}

function DestinationIcon({ folder, add }: { folder: boolean; add: boolean }) {
  const id = useId()
  const Base = folder ? IconFolderFilled : IconStackFilled
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <mask id={id}>
        <rect width="24" height="24" fill="white" />
        <circle cx="18" cy="17" r="7" fill="black" />
      </mask>
      <g mask={`url(#${id})`}><Base size={24} /></g>
      <path d="M13 16h10v2H13z" />
      {add && <path d="M17 12h2v10h-2z" />}
    </svg>
  )
}
