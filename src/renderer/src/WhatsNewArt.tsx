import { useEffect, useState } from 'react'
import { AgentFace, type AgentFaceState } from './AgentFace'

// The website's space colonies, cropped for the card, in the order releases use them.
const files = import.meta.glob<string>('./assets/whats-new/bg/*.webp', { eager: true, import: 'default' })
const COLONIES = [8, 9, 16, 11, 14, 4, 10, 2]
  .map((n) => files[`./assets/whats-new/bg/colony-${n}.webp`])
  .filter(Boolean)

/** The agent's day: it asks, works, finishes, looks at you and dozes off. */
const SEQUENCE: { face: AgentFaceState; ms: number; working?: boolean }[] = [
  { face: 'ask', ms: 1900 },
  { face: 'scan', ms: 4800, working: true },
  { face: 'happy', ms: 1700 },
  { face: 'gaze', ms: 2000 },
  { face: 'rest', ms: 1600 }
]
/** Times through the sequence before it stays asleep, so an ignored card costs nothing. */
const ROUNDS = 4

const still = () =>
  document.documentElement.hasAttribute('data-reduce-motion') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The picture on the What's New card. Each release gets one colony, the next in the list. The agent's
 * face plays over it for a few rounds, falls asleep, and wakes on hover. Reduced motion holds it still.
 */
export function WhatsNewArt({ release, agent, children }: { release: number; agent: boolean; children?: React.ReactNode }) {
  const [step, setStep] = useState(0)
  const [round, setRound] = useState(1)
  const [playing, setPlaying] = useState(() => agent && !still())
  const beat = SEQUENCE[step]

  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (step < SEQUENCE.length - 1) {
        setStep(step + 1)
        if (step + 1 === SEQUENCE.length - 1 && round >= ROUNDS) setPlaying(false)
      } else {
        setStep(0)
        setRound(round + 1)
      }
    }, beat.ms)
    return () => clearTimeout(timer)
  }, [playing, step, round, beat.ms])

  const play = () => {
    if (!agent || playing || still()) return
    setStep(0)
    setRound(1)
    setPlaying(true)
  }

  const face = still() ? 'gaze' : beat.face
  return (
    <div className="whats-new-card-shot" onPointerEnter={play}>
      <img className="whats-new-colony" src={COLONIES[release % COLONIES.length]} alt="" draggable={false} />
      {agent && (
        <div className="whats-new-agent" data-working={(playing && beat.working) || undefined} aria-hidden>
          <AgentFace state={face} working={playing && !!beat.working} size={44} />
        </div>
      )}
      {children}
    </div>
  )
}
