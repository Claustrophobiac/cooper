import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconCheck, IconCopy, IconX } from './icons'
import claude from './assets/agents/claude.svg'
import codex from './assets/agents/codex.png'
import opencode from './assets/agents/opencode.svg'
import opencodeLight from './assets/agents/opencode-light.svg'
import antigravity from './assets/agents/antigravity.png'
import './agent-manager.css'

const providers = [
  { name: 'Claude Code', logo: claude, match: /^claude(?:[-_ ]?code(?:[-_ ]cli)?)?$/i, action: 'claude' },
  { name: 'Codex', logo: codex, match: /^(?:openai[-_ ])?codex(?:[-_ ](?:cli(?:[-_ ]rs)?|desktop|app|mcp[-_ ]client))?$/i, action: 'codex' },
  { name: 'OpenCode', logo: opencode, match: /^opencode(?:[-_ ]cli)?$/i, action: 'opencode' },
  { name: 'Antigravity', logo: antigravity, match: /^(?:google[-_ ])?antigravity(?:[-_ ](?:cli|ide))?$/i, action: 'mcp' }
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
        <p>{config ? 'Add Cooper to your existing MCP configuration. Keep your other servers.' : `This command adds Cooper as an MCP server for ${name}.`}</p>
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
          <p>Start a new {name} session and ask it to list your Cooper Spaces. Review the request in Cooper.</p>
        </>}
      </div>
    </dialog>
  )
}

export function AgentManager({ busy, shortcut }: { busy: boolean; shortcut: string }) {
  const [setup, setSetup] = useState<Provider | null>(null)
  const [copied, setCopied] = useState<Action | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => {
      setCopied(null)
      setCopyStatus('')
    }, 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const [sessions, setSessions] = useState<Session[]>([])
  const [expanded, setExpanded] = useState('')
  const [historyUnavailable, setHistoryUnavailable] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const nextSessions = await window.cooper.agentSessions()
        if (active) {
          setHistoryUnavailable(false)
          setSessions(nextSessions)
        }
      } catch {
        if (active) setHistoryUnavailable(true)
      }
    }
    void refresh()
    const timer = setInterval(refresh, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [])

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
    ...provider, sessions: sessions.filter(session => provider.match.test(session.name))
  }))
  const other = sessions.filter(session => !providers.some(provider => provider.match.test(session.name)))
  async function copyManual(action: Action, label: string) {
    setCopied(null)
    setCopyStatus('')
    try {
      if (await window.cooper.agentAccess(action)) {
        setError('')
        setCopied(action)
        setCopyStatus(`${label} copied.`)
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
  function details(items: Session[], includeName: boolean) {
    return items.map(session => {
      const capabilities = [
        session.tabCount > 0 ? `${session.tabCount} ${session.tabCount === 1 ? 'tab' : 'tabs'}` : null,
        session.workspaceReadApproved ? 'Reads allowed' : null,
        session.approvedOrigins.length > 0
          ? 'Signed in: ' + session.approvedOrigins.map(o => {
              try { return new URL(o).host } catch { return o }
            }).join(', ')
          : null
      ].filter(Boolean)
      const parts = [
        includeName ? session.name : null,
        ...(capabilities.length ? capabilities : ['Connected'])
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
      <strong>Agents</strong>
      {historyUnavailable ? <span>Session history unavailable</span> : <span>{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}</span>}
    </div>
    <div className="agent-list">
      {groups.map(provider => {
        const { name, logo, sessions: items } = provider
        return (
          <div key={name}>
            <div className="agent-line">
              <AgentLogo logo={logo} />
              <strong>{name}</strong>
              {items.length ? <>
                <span className="agent-seen">Requested access</span>
                <button type="button" className="settings-btn" aria-label={'Manage ' + name} aria-expanded={expanded === name}
                  onClick={() => setExpanded(expanded === name ? '' : name)}>Manage</button>
              </> : <button type="button" className="settings-btn" disabled={busy} aria-label={'Set up ' + name}
                aria-haspopup="dialog" onClick={() => setSetup(provider)}>Set up</button>}
            </div>
            {expanded === name && items.length > 0 && details(items, false)}
          </div>
        )
      })}
      {other.length > 0 && <div>{details(other, true)}</div>}
    </div>
    {setup && <AgentSetup provider={setup} onClose={() => setSetup(null)} />}
    <div role="alert" className="agent-status-live">{error}</div>
    <div role="status" className="agent-sr-only">{copyStatus}</div>
    <div className="agent-line agent-manual">
      <span>Manual setup</span>
      <div className="agent-manual-actions">
        {copy('mcp', 'Copy MCP config', 'MCP config')}
        {copy('cli', 'Copy command', 'CLI command')}
        {copy('skill', 'Copy skill', 'Agent skill')}
      </div>
    </div>
    <p>Turn off Agent Access or press {shortcut} to revoke all access and close isolated tabs.</p>
  </>
}
