import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconCheck, IconCopy, IconTerminal2, IconX } from './icons'
import type { AgentProviderId, AgentProviderStatus } from '../../shared/types'
import claude from './assets/agents/claude.svg'
import codex from './assets/agents/codex.png'
import opencode from './assets/agents/opencode.svg'
import opencodeLight from './assets/agents/opencode-light.svg'
import antigravity from './assets/agents/antigravity.png'
import './agent-manager.css'

const providers = [
  { id: 'claude' as AgentProviderId, name: 'Claude Code', logo: claude, match: /^claude(?:[-_ ]?code(?:[-_ ]cli)?)?$/i, action: 'claude' as const },
  { id: 'codex' as AgentProviderId, name: 'Codex', logo: codex, match: /^(?:openai[-_ ])?codex(?:[-_ ](?:cli(?:[-_ ]rs)?|desktop|app|mcp[-_ ]client))?$/i, action: 'codex' as const },
  { id: 'opencode' as AgentProviderId, name: 'OpenCode', logo: opencode, match: /^opencode(?:[-_ ]cli)?$/i, action: 'opencode' as const },
  { id: 'antigravity' as AgentProviderId, name: 'Antigravity', logo: antigravity, match: /^(?:google[-_ ])?antigravity(?:[-_ ](?:cli|ide))?$/i, action: 'mcp' as const }
] as const

type Session = Awaited<ReturnType<typeof window.cooper.agentSessions>>[number]
type Action = Parameters<typeof window.cooper.agentAccess>[0]
type Provider = typeof providers[number]

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

const reduceMotion = () => document.documentElement.hasAttribute('data-reduce-motion')
  || matchMedia('(prefers-reduced-motion: reduce)').matches

const tabLabel = (count: number) => count === 0 ? 'No tabs open' : count === 1 ? '1 tab' : `${count} tabs`

/** What turning Agent Access off just ended, such as "Stopped Codex and closed 2 tabs." */
export function stoppedNote(sessions: Session[]): string {
  if (!sessions.length) return ''
  // MCP names are self-reported, so they are only ever shown.
  const names = [...new Set(sessions.map(({ name }) => providers.find(p => p.match.test(name))?.name ?? name))]
  const tabs = sessions.reduce((sum, session) => sum + session.tabCount, 0)
  return `Stopped ${new Intl.ListFormat('en').format(names)}${tabs ? ` and closed ${tabLabel(tabs)}` : ''}.`
}

const siteLabel = (origin: string) => {
  try { return new URL(origin).host || origin } catch { return origin }
}

function lastActive(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000)
  if (minutes < 1) return 'Active now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? '1 day ago' : `${days} days ago`
}

function AgentLogo({ logo }: Pick<Provider, 'logo'>) {
  return <>
    <img src={logo} className={logo === opencode ? 'agent-dark' : undefined} alt="" />
    {logo === opencode && <img src={opencodeLight} className="agent-light" alt="" />}
  </>
}

type Activity = Awaited<ReturnType<typeof window.cooper.agentActivity>>[number]

const ACTIVITY_LABELS: Record<string, string> = {
  'workspace.inspect': 'Read workspace',
  'workspace.search': 'Searched workspace',
  'workspace.find_duplicates': 'Looked for duplicates',
  'workspace.find_inactive': 'Looked for inactive tabs',
  'workspace.checkpoint': 'Saved a checkpoint',
  'workspace.checkpoints': 'Listed checkpoints',
  'workspace.preview': 'Planned changes',
  'workspace.apply': 'Changed workspace',
  'browser.list': 'Listed its tabs',
  'browser.open': 'Opened a page',
  'browser.navigate': 'Went to a page',
  'browser.snapshot': 'Read a page',
  'browser.query': 'Read a page',
  'browser.inspect_active': 'Read your current page',
  'browser.screenshot': 'Took a screenshot',
  'browser.console': 'Read page logs',
  'browser.network': 'Read network log',
  'browser.viewport': 'Resized a page',
  'browser.click': 'Clicked',
  'browser.hover': 'Pointed at an item',
  'browser.press_key': 'Pressed a key',
  'browser.fill': 'Filled a field',
  'browser.scroll': 'Scrolled',
  'browser.wait': 'Waited for a page',
  'browser.back': 'Went back',
  'browser.close': 'Closed a tab'
}

function siteName(detail?: string) {
  if (!detail) return ''
  return detail.split(', ').map(part => {
    try { return new URL(part).host } catch { return part }
  }).join(', ')
}

function AgentActivity({ items }: { items: Activity[] }) {
  const [all, setAll] = useState(false)
  // Agents repeat themselves. Fold runs of the same action into one row.
  const rows: (Activity & { count: number })[] = []
  for (const item of items) {
    const last = rows.at(-1)
    if (last && last.command === item.command && last.clientId === item.clientId && last.outcome === item.outcome && last.detail === item.detail) last.count++
    else rows.push({ ...item, count: 1 })
  }
  return <>
    <div className="agent-line agent-heading">
      <h2 className="settings-group-title">Recent activity</h2>
      {rows.length > 5 && (
        <button type="button" className="agent-disclosure" aria-expanded={all} onClick={() => setAll(v => !v)}>
          {all ? 'Show less' : 'Show all'}
        </button>
      )}
    </div>
    {rows.length === 0 ? <p>Nothing yet. What agents do in Cooper shows up here until you stop them or quit.</p> : (
      <ul className="agent-list agent-activity">
        {(all ? rows : rows.slice(0, 5)).map(row => (
          <li key={row.id}>
            <div>
              <span className="agent-activity-what">
                {ACTIVITY_LABELS[row.command] ?? row.command}{row.count > 1 && ` ×${row.count}`}
                {row.outcome !== 'allowed' && <em>{row.outcome === 'denied' ? 'Denied' : 'Failed'}</em>}
              </span>
              <span className="agent-activity-who">{[row.clientName, siteName(row.detail)].filter(Boolean).join(' · ')}</span>
            </div>
            <time dateTime={new Date(row.timestamp).toISOString()}>
              {new Date(row.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </time>
          </li>
        ))}
      </ul>
    )}
  </>
}

function AgentSetup({ provider, onClose }: { provider: Provider; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState('')
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'error'>('ready')
  const { action, name, logo } = provider
  const config = action === 'opencode' || action === 'mcp'
  const instruction = action === 'opencode'
    ? 'Merge the cooper entry into mcp in opencode.json.'
    : action === 'mcp'
      ? 'Merge the cooper entry into mcpServers in Antigravity’s MCP settings.'
      : window.cooper.platform === 'win32'
        ? 'Paste it in PowerShell and press Enter.'
        : 'Paste it in Terminal and press Return.'

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    let active = true
    window.cooper.agentPreview(action).then(
      text => { if (active) setPreview(text) },
      () => { if (active) setStatus('error') }
    )
    return () => { active = false; node.close() }
  }, [action])

  async function copySetup() {
    setStatus('copying')
    try {
      const enabled = await window.cooper.agentAccess(action, preview)
      setStatus(enabled ? 'copied' : 'error')
    } catch {
      setStatus('error')
    }
  }

  const copied = status === 'copied'
  return (
    <dialog ref={dialog} className="agent-setup" aria-labelledby="agent-setup-title"
      onCancel={onClose} onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}>
      <div className="agent-setup-content">
        <header className="agent-line">
          <AgentLogo logo={logo} />
          <h2 id="agent-setup-title">Set up {name}</h2>
          <button type="button" className="icon-btn" aria-label="Close setup" onClick={onClose}><IconX size={16} /></button>
        </header>
        <p>{config ? 'Add Cooper to your MCP configuration. Your other servers stay untouched.' : `Run this command once to register Cooper with ${name}.`}</p>
        {status === 'error' ? <p role="alert">Setup unavailable. Reopen setup to try again.</p> : <>
          <pre tabIndex={0}>{preview || 'Loading…'}</pre>
          <div className="agent-line">
            <div>
              <strong>{copied ? 'Next step' : 'After copying'}</strong>
              <p>{instruction}</p>
            </div>
            <button type="button" className={'settings-btn settings-btn-icon agent-setup-copy' + (copied ? '' : ' settings-btn-primary')}
              aria-live="polite" disabled={!preview || status === 'copying'} onClick={copySetup}>
              {copied ? <><IconCheck size={14} aria-hidden />Copied</> : config ? 'Copy config' : 'Copy command'}
            </button>
          </div>
        </>}
      </div>
    </dialog>
  )
}

export function AgentManager({ busy }: { busy: boolean }) {
  const [setup, setSetup] = useState<Provider | null>(null)
  const [copied, setCopied] = useState<Action | null>(null)
  const [liveStatus, setLiveStatus] = useState('')
  const [connectNote, setConnectNote] = useState('')
  const [workingId, setWorkingId] = useState<AgentProviderId | null>(null)
  const [providerStates, setProviderStates] = useState<Partial<Record<AgentProviderId, AgentProviderStatus>>>({})
  const [sessions, setSessions] = useState<Session[]>([])
  const [activity, setActivity] = useState<Activity[]>([])
  const [historyUnavailable, setHistoryUnavailable] = useState(false)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  /** Where rows sat before a session was removed, so the rest can slide up from there. */
  const before = useRef<Map<HTMLElement, number> | null>(null)

  useLayoutEffect(() => {
    const tops = before.current
    before.current = null
    if (!tops || reduceMotion()) return
    const shift = (el: HTMLElement | null | undefined) => {
      const top = el && tops.get(el)
      return top == null ? 0 : top - el!.getBoundingClientRect().top
    }
    // Measure every row before animating any: a moving group would skew its own sessions.
    const moves = [...tops.keys()].filter(el => el.isConnected).map(el =>
      [el, shift(el) - shift(el.parentElement?.closest<HTMLElement>('[data-slide]'))] as const)
    for (const [el, y] of moves) {
      if (y) el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 200, easing: EASE_OUT })
    }
  }, [sessions])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => {
      setCopied(null)
      setLiveStatus('')
    }, 2000)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const [nextSessions, nextProviders, nextActivity] = await Promise.all([
          window.cooper.agentSessions(),
          window.cooper.agentProviders(),
          window.cooper.agentActivity()
        ])
        if (active) {
          setHistoryUnavailable(false)
          setSessions(nextSessions)
          setActivity(nextActivity)
          const map: Partial<Record<AgentProviderId, AgentProviderStatus>> = {}
          for (const item of nextProviders) map[item.id] = item
          setProviderStates(map)
        }
      } catch {
        if (active) setHistoryUnavailable(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [])

  async function toggleConnect(provider: Provider, connect: boolean) {
    setWorkingId(provider.id)
    setError('')
    try {
      const updated = await window.cooper.agentConnect(provider.id, connect)
      setProviderStates(prev => ({ ...prev, [provider.id]: updated }))
      if (connect) {
        const where = updated.setups > 1 ? ` in all ${updated.setups} of your setups` : ''
        setConnectNote(where && `Connected ${provider.name}${where}.`)
        setLiveStatus(`Connected ${provider.name}${where}. Start a new session to use Cooper.`)
      } else {
        setConnectNote('')
        setLiveStatus(`Disconnected ${provider.name}.`)
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : ''
      setError(detail ? `${detail} Use manual setup below instead.` : `Unable to update ${provider.name}. Use manual setup below instead.`)
    } finally {
      setWorkingId(null)
    }
  }

  async function revoke(id: string, row: HTMLElement | null) {
    try {
      await window.cooper.stopAgent(id)
      setError('')
      await row?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' }).finished
      const root = list.current
      if (!root) return
      if (row?.contains(document.activeElement)) {
        const rows = [...root.querySelectorAll<HTMLElement>('.agent-session')]
        const index = rows.indexOf(row)
        const next = rows[index + 1] ?? rows[index - 1]
        ;(next?.querySelector('button') ?? root).focus({ preventScroll: true })
      }
      before.current = new Map([...root.querySelectorAll<HTMLElement>('[data-slide]')]
        .map(el => [el, el.getBoundingClientRect().top]))
      setSessions(current => current.filter(session => session.id !== id))
    } catch {
      setError('Unable to stop this session. Turn off Agent Access to disconnect all tools.')
    }
  }

  // MCP names are self-reported. Only use them for display, never for authorization.
  const groups = providers.map(provider => ({
    ...provider,
    status: providerStates[provider.id],
    sessions: sessions.filter(session => provider.match.test(session.name))
  }))
  const other = sessions.filter(session => !providers.some(provider => provider.match.test(session.name)))

  async function copyManual(action: Action, label: string) {
    setCopied(null)
    setLiveStatus('')
    try {
      if (await window.cooper.agentAccess(action)) {
        setError('')
        setCopied(action)
        setLiveStatus(`${label} copied.`)
      }
    } catch {
      setError('Unable to copy setup text. Reopen settings and try again.')
    }
  }

  const copy = (action: Action, text: string, label: string) => (
    <button type="button" className="settings-btn settings-btn-icon agent-copy" disabled={busy} onClick={() => void copyManual(action, label)}>
      <span style={{ visibility: copied === action ? 'hidden' : 'visible' }}><IconCopy size={14} aria-hidden />{text}</span>
      {copied === action && <span className="agent-copy-done" aria-hidden><IconCheck size={14} aria-hidden />Copied</span>}
    </button>
  )

  function renderSessions(items: Session[], includeName: boolean) {
    return (
      <ul className="agent-sessions">
        {items.map(session => {
          const tabs = tabLabel(session.tabCount)
          const signedIn = session.approvedOrigins.length > 0
            && 'Signed in to ' + session.approvedOrigins.map(siteLabel).join(', ')
          const detail = [includeName && tabs, signedIn].filter(Boolean).join(' · ')
          return (
            <li className="agent-session" key={session.id} data-slide>
              <div>
                <span>{includeName ? session.name : tabs}</span>
                {detail && <p>{detail}</p>}
              </div>
              <span className="agent-seen">{lastActive(session.lastSeenAt)}</span>
              <button type="button" className="settings-btn agent-session-stop" aria-label={`Stop ${session.name}`}
                onClick={event => void revoke(session.id, event.currentTarget.closest('li'))}>Stop</button>
            </li>
          )
        })}
      </ul>
    )
  }

  const appHint = (connected: boolean, items: Session[]) => {
    const tabs = items.reduce((sum, session) => sum + session.tabCount, 0)
    if (tabs) return `Working in ${tabLabel(tabs)}`
    if (items.length) return items.length === 1 ? '1 active session' : `${items.length} active sessions`
    return connected ? 'Connected. Start a new session to use Cooper.' : 'Not connected'
  }

  return <>
    <div className="settings-group">
      <div className="agent-line agent-heading">
        <h2 className="settings-group-title">Apps</h2>
        {historyUnavailable && <span>Status unavailable</span>}
      </div>
      <div className="settings-group-rows agent-apps" ref={list} tabIndex={-1}>
        {groups.map(provider => {
          const { id, name, logo, status, sessions: items } = provider
          const connected = !!status?.connected
          return (
            <div key={id} data-slide>
              <div className="settings-row">
                <AgentLogo logo={logo} />
                <div className="settings-row-text">
                  <span className="settings-row-label">{name}</span>
                  <span className="settings-row-hint">{appHint(connected, items)}</span>
                </div>
                <button type="button" className="settings-btn" disabled={busy || workingId === id}
                  aria-label={(connected ? 'Disconnect ' : 'Connect ') + name}
                  onClick={() => void toggleConnect(provider, !connected)}>{connected ? 'Disconnect' : 'Connect'}</button>
              </div>
              {items.length > 0 && renderSessions(items, false)}
            </div>
          )
        })}
        {other.length > 0 && (
          <div data-slide>
            <div className="settings-row">
              <IconTerminal2 className="agent-other" size={18} aria-hidden />
              <div className="settings-row-text">
                <span className="settings-row-label">Other tools</span>
                <span className="settings-row-hint">{appHint(true, other)}</span>
              </div>
            </div>
            {renderSessions(other, true)}
          </div>
        )}
      </div>
      {connectNote && <p>{connectNote}</p>}
      <div role="alert" className="agent-status-live">{error}</div>
      <div role="status" className="agent-sr-only">{liveStatus}</div>
    </div>
    <div className="settings-group">
      <div className="settings-group-rows">
        <div className="settings-row agent-manual">
          <div className="settings-row-text">
            <span className="settings-row-label">Set up another tool</span>
            <span className="settings-row-hint">For tools that use MCP or a terminal.</span>
          </div>
          <div className="agent-manual-actions">
            {copy('mcp', 'Copy MCP config', 'MCP config')}
            {copy('cli', 'Copy CLI command', 'CLI command')}
          </div>
        </div>
      </div>
      <div className="agent-manual-links">
        <span>Manual setup:</span>
        {providers.map(provider => (
          <button key={provider.id} type="button" className="agent-link-btn"
            aria-haspopup="dialog" onClick={() => setSetup(provider)}>
            {provider.name}
          </button>
        ))}
      </div>
    </div>
    <div className="settings-group"><AgentActivity items={activity} /></div>
    {setup && <AgentSetup provider={setup} onClose={() => setSetup(null)} />}
  </>
}
