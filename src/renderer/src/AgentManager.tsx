import { useEffect, useState } from 'react'
import { IconCopy } from './icons'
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

export function AgentManager({ busy, run, shortcut }: {
  busy: boolean
  run: (action: Action) => Promise<void>
  shortcut: string
}) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [expanded, setExpanded] = useState('')
  const [historyUnavailable, setHistoryUnavailable] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const next = await window.cooper.agentSessions()
        if (active) {
          setHistoryUnavailable(false)
          setSessions(next)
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
      setError('Could not stop the session. Try again.')
    }
  }

  // MCP names are self-reported. Only use them for display, never for authorization.
  const groups = providers.map(provider => ({
    ...provider, sessions: sessions.filter(session => provider.match.test(session.name))
  }))
  const other = sessions.filter(session => !providers.some(provider => provider.match.test(session.name)))
  const copy = (action: Action, text: string) => (
    <button className="settings-btn" disabled={busy} onClick={() => void run(action)}>
      <IconCopy size={14} aria-hidden />{text}
    </button>
  )
  function details(items: Session[]) {
    return items.map(session => (
      <div className="agent-line agent-session" key={session.id}>
        <span>Reported as {session.name} · Last request {new Date(session.lastSeenAt).toLocaleString()}</span>
        <button className="settings-btn" onClick={() => void revoke(session.id)}>Stop session</button>
      </div>
    ))
  }

  return <>
    <div className="agent-line agent-heading">
      <strong>Your agents</strong>
      {historyUnavailable ? <span>Session history unavailable</span> : <span>{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}</span>}
    </div>
    <div className="agent-list">
      {groups.map(({ name, logo, action, sessions: items }) => (
        <div key={name}>
          <div className="agent-line">
            <img src={logo} className={logo === opencode ? "agent-dark" : undefined} alt="" />
            {logo === opencode && <img src={opencodeLight} className="agent-light" alt="" />}
            <strong>{name}</strong>
            {items.length ? <>
              <span className="agent-seen">Requested access</span>
              <button className="settings-btn" aria-label={'Manage ' + name} aria-expanded={expanded === name}
                onClick={() => setExpanded(expanded === name ? '' : name)}>Manage</button>
            </> : <button className="settings-btn" disabled={busy} aria-label={'Connect ' + name}
              title={action === 'mcp' || action === 'opencode' ? 'Copy setup configuration' : 'Copy setup command'}
              onClick={() => void run(action)}>Connect</button>}
          </div>
          {expanded === name && items.length > 0 && details(items)}
        </div>
      ))}
      {other.length > 0 && <div>{details(other)}</div>}
    </div>
    {error && <div role="alert">{error}</div>}
    <div className="agent-line agent-manual">
      <span>Manual setup</span>
      <div className="agent-manual-actions">
        {copy('mcp', 'Copy MCP config')}
        {copy('cli', 'Copy command')}
      </div>
    </div>
    <div className="agent-line agent-skill">
      <div><strong>Optional agent skill</strong>
        <p>Teach agents to work with Cooper’s Spaces, Paths and preview plans.</p>
      </div>
      {copy('skill', 'Copy agent skill')}
    </div>
    <div className="agent-line agent-stop">
      <div><strong>Emergency stop</strong>
        <p>Press {shortcut} to revoke access and close all isolated browser tabs.</p>
      </div>
      <button className="settings-btn" disabled={busy} onClick={() => void run('disable')}>Revoke all access</button>
    </div>
  </>
}
