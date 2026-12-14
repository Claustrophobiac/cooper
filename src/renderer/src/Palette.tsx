import { IconArrowLeft, IconChevronRight, IconDots, IconSearch } from '@tabler/icons-react'
import { LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SearchHit, Snapshot } from '../../shared/types'
import type { Settings } from '../../shared/settings'
import { hasPrimaryMod, isMac } from '../../shared/platform'
import {
  acceleratorKeys,
  eventToAccelerator,
  resolveShortcut,
  SHORTCUT_DEFS,
  shortcutHint
} from '../../shared/shortcuts'
import { parseQuery } from '../../shared/palette'
import { buildPalette, colors, ranked, type Memory, type PaletteContext, type Row, type Screen } from './paletteCommands'
import { ShortcutHint } from './ShortcutHint'
import { paintRoot } from './tint'
import './palette.css'

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const
type Frame = { screen?: Screen; query: string; selected?: string; scroll?: number; color?: string }
type Session = PaletteContext & {
  s: Snapshot
  settings: Settings
  key: number
  commandId?: string
}

export function Palette() {
  const [session, set] = useState<Session>()
  useEffect(() => {
    let epoch = 0
    const off = api.onCommand(async (cmd) => {
      if (cmd.type === 'palette-close') {
        epoch++
        set(undefined)
        return
      }
      if (cmd.type !== 'palette-open') return
      const key = ++epoch
      if (cmd.hue !== undefined) paintRoot(cmd.hue, cmd.colorway, cmd.vivid)
      const [s, settings, context] = await Promise.all([api.ready(), api.getSettings(), api.paletteContext()])
      if (key === epoch) set({ s, settings, ...context, key, commandId: cmd.commandId })
    })
    return () => {
      epoch++
      off()
    }
  }, [])
  return session ? <PaletteSession key={session.key} session={session} /> : null
}

function readMemory(key: string): Memory {
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(data?.favorites) && Array.isArray(data.recent) && data.uses) return data
  } catch {
    /* Storage can be unavailable. */
  }
  return { favorites: [], recent: [], uses: {} }
}

function PaletteSession({ session }: { session: Session }) {
  const { settings, folded, fullscreen } = session
  const [s, setSnapshot] = useState(session.s)
  const [prefs, setPrefs] = useState(settings)
  const key = 'cooper.palette.v1.' + s.activeSpaceId
  const [memory, setMemory] = useState(() => readMemory(key))
  const stack = useRef<Frame[]>([])
  const [frame, setFrame] = useState<Frame>({ query: session.commandId ? '>' : '', selected: session.commandId })
  const { screen, query } = frame
  const [response, setResponse] = useState<{ query: string; hits: SearchHit[] }>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const color = useRef('')
  const current = useRef(frame)
  current.current = frame
  const state = useRef(memory)
  state.current = memory
  const parsed = parseQuery(query, prefs.siteShortcuts)
  const search = !screen && !parsed.prefix
  const pending = search && !parsed.shortcut && !parsed.address && response?.query !== parsed.text
  const deferred = useRef<{ query: string; newPath: boolean } | null>(null)
  const scroll = useRef<number | null>(null)
  const shortcut = resolveShortcut('searchPaths', prefs.shortcuts)
  const profile = s.spaces.find((p) => p.id === s.activeSpaceId)!
  useLayoutEffect(() => {
    paintRoot(profile.hue, prefs.colorway, profile.vivid)
    document.documentElement.toggleAttribute('data-high-contrast', prefs.highContrastText)
  }, [profile, prefs])
  useEffect(() => {
    if (!search || response?.query === parsed.text) return
    let active = true
    const run = () =>
      void api
        .search(parsed.text)
        .then((hits) => {
          if (active) setResponse({ query: parsed.text, hits })
        })
        .catch(() => {
          if (active) setResponse({ query: parsed.text, hits: [] })
        })
    const timer = parsed.text ? setTimeout(run, 35) : undefined
    if (!timer) run()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [search, parsed.text, response])
  useLayoutEffect(() => {
    input.current?.focus()
    if (screen?.form) input.current?.select()
    if (screen?.record) {
      void api.setRecordingShortcut(true)
      return () => {
        void api.setRecordingShortcut(false)
      }
    }
  }, [screen])
  function save(next: Memory) {
    state.current = next
    setMemory(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Keep session preferences in memory. */
    }
  }
  function favorite(id: string) {
    const m = state.current
    save({ ...m, favorites: m.favorites.includes(id) ? m.favorites.filter((x) => x !== id) : [...m.favorites, id] })
  }
  function remember(r: Row) {
    const m = state.current
    // Only stable command and object IDs. History result IDs contain encoded URLs.
    if (r.command) save({ ...m, uses: { ...m.uses, [r.id]: Math.min(100, (m.uses[r.id] || 0) + 1) } })
    else if (/^(section|folder|path|pin):/.test(r.id))
      save({ ...m, recent: [r.id, ...m.recent.filter((x) => x !== r.id)].slice(0, 20) })
  }
  function push(screen: Screen, text = '') {
    deferred.current = null
    if (!screen.created || !current.current.screen?.form) {
      stack.current.push({ ...current.current, scroll: list.current?.scrollTop, color: color.current })
    }
    if (screen.created) void api.ready().then(setSnapshot)
    color.current = ''
    scroll.current = 0
    setError('')
    setFrame({ screen, query: text })
  }
  function back() {
    deferred.current = null
    const last = stack.current.pop()
    if (!last) {
      void api.closePalette()
      return
    }
    scroll.current = last.scroll ?? 0
    color.current = last.color ?? ''
    setError('')
    setFrame(last)
  }
  async function finish(fn: () => unknown) {
    await api.closePalette()
    await fn()
  }
  async function update(patch: Partial<Settings>) {
    setPrefs(await api.updateSettings(patch))
  }
  const rows = useMemo(
    () =>
      screen
        ? screen.rows(query.trim(), prefs)
        : buildPalette(
            {
              api,
              s,
              prefs,
              extensions: session.extensions,
              folded,
              fullscreen,
              memory,
              push,
              back,
              finish,
              update,
              favorite,
              color: () => color.current
            },
            query,
            search && response?.query === parsed.text ? response.hits : []
          ),
    [screen, query, prefs, memory, s, session.extensions, folded, fullscreen, response, parsed.text, search]
  )
  const requested = rows.findIndex((r) => r.id === frame.selected)
  const sel =
    requested >= 0
      ? requested
      : rows.findIndex((r) => !r.danger && r.group !== 'Suggestions' && r.group !== 'Available commands')
  const selected = rows[sel]
  const select = (r: Row) => {
    deferred.current = null
    setFrame((f) => ({ ...f, selected: r.id }))
  }
  useLayoutEffect(() => {
    if (scroll.current !== null && list.current) {
      list.current.scrollTop = scroll.current
      scroll.current = null
    } else list.current?.querySelector('[data-i="' + sel + '"]')?.scrollIntoView({ block: 'nearest' })
  }, [sel, screen, query])
  const actions = (r?: Row) => {
    if (!r?.actions) return
    const items = r.actions()
    push({ title: r.name, placeholder: 'Search actions', rows: (v) => (v ? ranked(items, v, memory) : items) })
  }
  const showActions = useRef(() => {})
  showActions.current = () => actions(selected)
  useEffect(
    () =>
      api.onCommand((cmd) => {
        if (cmd.type === 'palette-actions') showActions.current()
      }),
    []
  )
  async function choose(r?: Row, newPath = false) {
    if (!r || busy.current) return
    deferred.current = null
    busy.current = true
    setError('')
    try {
      remember(r)
      if (newPath && r.url) await api.openInput(r.url)
      else await r.run()
    } catch {
      setError('Could not complete this action. Try again.')
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    if (!pending && deferred.current?.query === query) {
      const { newPath } = deferred.current
      deferred.current = null
      void choose(selected, newPath)
    }
  }, [pending, query])
  const invoked = useRef(false)
  useEffect(() => {
    if (!session.commandId || invoked.current) return
    invoked.current = true
    const command = rows.find((r) => r.id === session.commandId && r.command)
    if (command) void choose(command)
    else setError('This command is unavailable on the current page.')
  }, [session.commandId, rows])
  function change(value: string) {
    deferred.current = null
    scroll.current = 0
    setError('')
    setFrame({ screen, query: value })
  }
  async function keyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    const accel = eventToAccelerator(e)
    if (screen?.record) {
      e.preventDefault()
      if (e.key === 'Escape') {
        back()
        return
      }
      if (['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return
      if (/^(Ctrl|CmdOrCtrl)\+[1-9]$/.test(accel ?? '')) {
        setError('Reserved for switching tabs or profiles.')
        return
      }
      if (!accel) {
        setError('Include a modifier key or press a function key.')
        return
      }
      const conflict = SHORTCUT_DEFS.find(
        (d) => d.id !== screen.record && resolveShortcut(d.id, prefs.shortcuts) === accel
      )
      if (conflict) {
        setError('Already assigned to ' + conflict.label)
        return
      }
      await update({ shortcuts: { ...prefs.shortcuts, [screen.record]: accel } })
      back()
      back()
      return
    }
    if (accel && accel === shortcut) {
      e.preventDefault()
      actions(selected)
      return
    }
    if (e.key === 'Escape' || (e.key === 'Backspace' && !query && screen)) {
      e.preventDefault()
      back()
      return
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      if (rows.length) select(rows[Math.max(0, Math.min(rows.length - 1, sel + (e.key === 'ArrowUp' ? -1 : 1)))])
    } else if (e.key === 'Tab') {
      if (screen?.colors) {
        e.preventDefault()
        const step = e.shiftKey ? -1 : 1
        color.current = colors[(colors.indexOf(color.current) + step + colors.length) % colors.length]
        setFrame((f) => ({ ...f }))
        return
      }
      e.preventDefault()
      if (selected?.next) void choose(selected)
      else if (selected?.command) change((parsed.prefix || '>') + selected.name)
      else if (selected?.actions) actions(selected)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (e.repeat) return
      if (!screen && !parsed.prefix && e.shiftKey && prefs.shiftReturnEngine && parsed.text) {
        await api.openInput(parsed.text, prefs.shiftReturnEngine)
        return
      }
      if (pending && !frame.selected) {
        deferred.current = { query, newPath: hasPrimaryMod(e) }
        return
      }
      void choose(selected, hasPrimaryMod(e))
    }
  }

  const hint = screen?.form
    ? 'confirm'
    : selected?.next
      ? 'choose'
      : selected?.value !== undefined
        ? 'toggle'
        : selected?.command
          ? 'run'
          : 'open'
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion={prefs.reduceMotion ? 'always' : 'user'}>
        <m.div
          className="palette-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) void api.closePalette()
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: prefs.reduceMotion ? 0 : 0.12 }}
        >
          <m.div
            className="palette command-palette"
            role="dialog"
            aria-modal
            aria-label="Search or run a command"
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: prefs.reduceMotion ? 0 : 0.18, ease }}
          >
            {screen && (
              <div className="command-context">
                <button
                  type="button"
                  aria-label="Back"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={back}
                >
                  <IconArrowLeft size={15} />
                </button>
                <span>{screen.title}</span>
              </div>
            )}
            <div className="palette-input-row">
              <IconSearch size={16} aria-hidden />
              <input
                ref={input}
                autoFocus
                className="palette-input"
                placeholder={screen?.placeholder ?? (screen ? 'Filter options' : 'Search or run a command…')}
                aria-label={screen?.title ?? 'Search or run a command'}
                value={query}
                readOnly={!!screen?.record}
                spellCheck={false}
                autoComplete="off"
                aria-keyshortcuts={screen?.colors ? 'Tab' : undefined}
                role="combobox"
                aria-expanded
                aria-controls="palette-list"
                aria-activedescendant={selected ? 'palette-row-' + sel : undefined}
                onChange={(e) => change(e.target.value)}
                onKeyDown={keyDown}
              />
              {!screen && !query && (
                <button
                  type="button"
                  className="command-browse"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => change('>')}
                >
                  Actions <kbd>&gt;</kbd>
                </button>
              )}
            </div>
            {screen?.colors && (
              <div className="command-colors" role="group" aria-label="Space color">
                {colors.map((value, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={value === color.current}
                    aria-label={
                      ['Default', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Black', 'White'][i]
                    }
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      color.current = value
                      setFrame((f) => ({ ...f }))
                      input.current?.focus()
                    }}
                  >
                    {value || '○'}
                  </button>
                ))}
              </div>
            )}
            <div className="palette-list" id="palette-list" role="listbox" ref={list} aria-label="Results">
              {rows.map((r, i) => {
                const Glyph = r.icon
                const group = r.group
                const keys = r.shortcut ? shortcutHint(r.shortcut, prefs.shortcuts) : ''
                return (
                  <Fragment key={r.id}>
                    {group && group !== rows[i - 1]?.group && (
                      <div role="presentation" className="palette-label">
                        {group}
                      </div>
                    )}
                    <div
                      className="palette-row"
                      id={'palette-row-' + i}
                      role="option"
                      aria-selected={i === sel}
                      data-i={i}
                      onPointerMove={(event) => {
                        // Chromium can dispatch a stationary pointer event when the list changes beneath it.
                        if (!event.movementX && !event.movementY) return
                        if (sel !== i && !deferred.current) select(r)
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => void choose(r, hasPrimaryMod(e))}
                    >
                      <span className="command-icon">
                        {r.emoji ||
                          (r.hue !== undefined ? (
                            <span className="command-dot" style={{ background: 'oklch(0.66 0.15 ' + r.hue + ')' }} />
                          ) : r.favicon ? (
                            <Favicon key={r.favicon} row={r} />
                          ) : (
                            <Glyph stroke={1.7} size={16} aria-hidden />
                          ))}
                      </span>
                      <span className="palette-title">
                        <Highlight text={r.name} query={screen?.form ? '' : parsed.query} />
                      </span>
                      <span className="command-detail">{r.detail}</span>
                      {r.value !== undefined && (
                        <span className="command-switch" data-on={r.value} aria-label={r.value ? 'On' : 'Off'}>
                          {r.value ? 'On' : 'Off'}
                        </span>
                      )}
                      {keys && <span className="command-shortcut">{keys}</span>}
                      {r.next && <IconChevronRight size={13} aria-hidden />}
                      {r.actions && i === sel && (
                        <button
                          type="button"
                          className="command-more"
                          aria-label={'Actions for ' + r.name}
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation()
                            actions(r)
                          }}
                        >
                          <IconDots size={15} />
                        </button>
                      )}
                    </div>
                  </Fragment>
                )
              })}
            </div>
            <div role="status" aria-live="polite">
              {(error || (!rows.length && !pending)) && (
                <div className="palette-empty">
                  {error ||
                    (screen?.record
                      ? 'Press a key combination to assign it.'
                      : screen?.form
                        ? screen.placeholder
                        : 'No matching actions. Try a different name.')}
                </div>
              )}
            </div>
            <div className="palette-foot">
              {screen?.colors && <ShortcutHint keys={['Tab']} label="color" />}
              {!screen?.record && (
                <>
                  <ShortcutHint keys={['↑', '↓']} label="navigate" />
                  <ShortcutHint keys={[isMac() ? '↵' : 'Enter']} label={hint} />
                  {selected?.url && <ShortcutHint keys={isMac() ? ['⌘', '↵'] : ['Ctrl', 'Enter']} label="new path" />}
                  {selected?.actions && <ShortcutHint keys={acceleratorKeys(shortcut)} label="actions" />}
                </>
              )}
              <ShortcutHint keys={['Esc']} label={screen ? 'back' : 'close'} />
            </div>
          </m.div>
        </m.div>
      </MotionConfig>
    </LazyMotion>
  )
}

function Highlight({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  )
}

function Favicon({ row }: { row: Row }) {
  const [broken, setBroken] = useState(false)
  const Glyph = row.icon
  return broken ? (
    <Glyph size={16} stroke={1.7} aria-hidden />
  ) : (
    <img src={row.favicon!} alt="" onError={() => setBroken(true)} />
  )
}
