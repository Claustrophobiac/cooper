import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconCheck, IconCopy, IconX } from './icons'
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

function AgentLogo({ logo }: Pick<Provider, 'logo'>) {
  return <>
    <img src={logo} className={logo === opencode ? 'agent-dark' : undefined} alt="" />
    {logo === opencode && <img src={opencodeLight} className="agent-light" alt="" />}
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

export function AgentManager({ busy }: { busy: boolean; shortcut: string }) {
  const [setup, setSetup] = useState<Provider | null>(null)
  const [copied, setCopied] = useState<Action | null>(null)
  const [liveStatus, setLiveStatus] = useState('')
  const [connectNote, setConnectNote] = useState('')
  const [showManual, setShowManual] = useState(false)
  const [workingId, setWorkingId] = useState<AgentProviderId | null>(null)
  const [providerStates, setProviderStates] = useState<Partial<Record<AgentProviderId, AgentProviderStatus>>>({})
  const [sessions, setSessions] = useState<Session[]>([])
  const [historyUnavailable, setHistoryUnavailable] = useState(false)
  const [error, setError] = useState('')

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
        const [nextSessions, nextProviders] = await Promise.all([
          window.cooper.agentSessions(),
          window.cooper.agentProviders()
        ])
        if (active) {
          setHistoryUnavailable(false)
          setSessions(nextSessions)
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
        const msg = `Connected ${provider.name}. Start a new session to use Cooper.`
        setConnectNote(msg)
        setLiveStatus(msg)
      } else {
        setConnectNote('')
        setLiveStatus(`Disconnected ${provider.name}.`)
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : ''
      setError(detail ? `${detail} Use Manual setup instead.` : `Unable to update ${provider.name}. Use Manual setup instead.`)
      setShowManual(true)
    } finally {
      setWorkingId(null)
    }
  }

  async function revoke(id: string) {
    try {
      await window.cooper.stopAgent(id)
      setSessions(current => current.filter(session => session.id !== id))
      setError('')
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
    return items.map(session => {
      const capabilities = [
        session.tabCount > 0 ? `${session.tabCount} ${session.tabCount === 1 ? 'tab' : 'tabs'}` : null,
        session.approvedOrigins.length > 0
          ? 'Signed in: ' + session.approvedOrigins.map(o => {
              try { return new URL(o).host } catch { return o }
            }).join(', ')
          : null
      ].filter(Boolean)
      const parts = [
        includeName ? session.name : null,
        ...(capabilities.length ? capabilities : ['Active session'])
      ].filter(Boolean)
      return (
        <div className="agent-line agent-session" key={session.id}>
          <span>{parts.join(' · ')}</span>
          <button type="button" className="settings-btn" aria-label={`Stop ${session.name}`} onClick={() => void revoke(session.id)}>Stop</button>
        </div>
      )
    })
  }

  return <>
    <div className="agent-line agent-heading">
      <strong>Connected apps</strong>
      {historyUnavailable
        ? <span>Status unavailable</span>
        : sessions.length > 0
          ? <span>{sessions.length} active {sessions.length === 1 ? 'session' : 'sessions'}</span>
          : <span>One-click setup</span>}
    </div>
    <div className="agent-list">
      {groups.map(provider => {
        const { id, name, logo, status, sessions: items } = provider
        const connected = !!status?.connected
        const pending = busy || workingId === id
        return (
          <div key={id}>
            <div className="agent-line">
              <AgentLogo logo={logo} />
              <strong>{name}</strong>
              {connected ? <>
                <span className="agent-seen">Connected</span>
                <button type="button" className="settings-btn" disabled={pending} aria-label={'Disconnect ' + name}
                  onClick={() => void toggleConnect(provider, false)}>Disconnect</button>
              </> : (
                <button type="button" className="settings-btn" disabled={pending} aria-label={'Connect ' + name}
                  onClick={() => void toggleConnect(provider, true)}>Connect</button>
              )}
            </div>
            {items.length > 0 && renderSessions(items, false)}
          </div>
        )
      })}
      {other.length > 0 && <div>{renderSessions(other, true)}</div>}
    </div>
    {connectNote && <p className="agent-note">{connectNote}</p>}
    {setup && <AgentSetup provider={setup} onClose={() => setSetup(null)} />}
    <div role="alert" className="agent-status-live">{error}</div>
    <div role="status" className="agent-sr-only">{liveStatus}</div>
    <div className="agent-manual-block">
      <button type="button" className="agent-disclosure" aria-expanded={showManual}
        onClick={() => setShowManual(v => !v)}>
        {showManual ? 'Hide manual setup' : 'Manual setup for other clients'}
      </button>
      {showManual && (
        <div className="agent-manual-body">
          <div className="agent-manual-actions">
            {copy('mcp', 'Copy MCP config', 'MCP config')}
            {copy('cli', 'Copy CLI command', 'CLI command')}
          </div>
          <div className="agent-manual-links">
            {providers.map(provider => (
              <button key={provider.id} type="button" className="agent-link-btn"
                aria-haspopup="dialog" onClick={() => setSetup(provider)}>
                {provider.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  </>
}
