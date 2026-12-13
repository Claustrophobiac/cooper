'use client'
import { createRoot } from 'react-dom/client'
import { LazyMotion, domAnimation } from 'motion/react'
import { DEFAULT_SETTINGS } from '../shared/settings'
import type { DownloadInfo, UpdateState } from '../shared/types'
import { SidebarFooter } from './src/App'
import './src/styles.css'

type Scenario = {
  label: string
  width: number
  name?: string
  update?: 'ready' | 'manual'
  file?: string
  count?: number
  state?: DownloadInfo['state']
  unknown?: boolean
  minimal?: boolean
  toast?: boolean
  note?: string
}
const long = 'Cooper-Desktop-Release-Candidate-2026.12.14-universal.dmg'
const cases: Scenario[] = [
  { label: 'Idle', width: 280 },
  { label: 'Update ready', width: 280, update: 'ready' },
  { label: 'Update and short download', note: 'Before · Update covered the profile name.', width: 280, update: 'ready', file: 'a.zip' },
  { label: 'Update and long download', note: 'Before · Update ran off the left edge and Extensions covered the profile.', width: 280, update: 'ready', file: long },
  { label: 'Completed', width: 280, update: 'ready', file: long, state: 'completed' },
  { label: 'Narrow · manual update', note: 'Before · Update covered the profile chevron.', width: 220, update: 'manual' },
  { label: 'Narrow · all actions', note: 'Before · The download covered the profile and pushed the other actions offscreen.', width: 220, update: 'ready', file: long },
  { label: 'Narrow · download only', note: 'Before · The download covered the profile and pushed the other actions offscreen.', width: 220, file: long },
  { label: 'Unknown size · Arabic', width: 320, name: 'الشخصي', file: 'تقرير.pdf', unknown: true },
  { label: 'Three downloads · mixed text', note: 'Before · Update overlapped the profile name.', width: 320, update: 'manual', name: 'Cooper فريق', count: 3 },
  { label: 'Thirty downloads · long profile', note: 'Before · Update overlapped the profile name.', width: 420, update: 'ready', name: long, count: 30 },
  { label: 'Wide · long filename', note: 'Before · The download arrow shrank to a tiny mark.', width: 420, file: long, update: 'ready' },
  { label: 'Cancelled · emoji', width: 220, name: '🧭', file: long, state: 'cancelled' },
  { label: 'Failed · tall text', width: 280, name: '🪴 Équipe กรุงเทพ', file: long, state: 'interrupted' },
  { label: 'Optional buttons hidden · empty name', width: 220, minimal: true, name: '', update: 'ready' },
  { label: 'Long sentence · optional buttons hidden', width: 320, minimal: true, name: 'My personal projects. Notes and research for this year.' },
  { label: 'Toast during download', width: 280, toast: true, file: long, update: 'ready' }
]
function Example({ c }: { c: Scenario }) {
  const update: UpdateState = {
    channel: 'stable', currentVersion: '1', version: '2', status: c.update === 'manual' ? 'available' : c.update ?? 'idle',
    manualDownload: c.update === 'manual', progress: null, releaseUrl: null, checkedAt: null, error: null
  }
  const downloads: DownloadInfo[] = Array.from({ length: c.count ?? (c.file ? 1 : 0) }, (_, i) => ({
    id: String(i), filename: c.file ?? 'notes.pdf', url: '', state: c.state ?? 'progressing',
    total: c.unknown ? 0 : 100, received: c.state === 'completed' ? 100 : 48, startedAt: Date.now(), savePath: ''
  }))
  const spaces = [{ id: '1', name: c.name ?? 'Personal', icon: '', hue: 90, vivid: 1, isolated: false, currentPathId: null, order: 0, createdAt: 0 }]
  const prefs = { ...DEFAULT_SETTINGS, showNewSpaceButton: !c.minimal, alwaysShowDownloadsButton: !c.minimal }
  return <section>
    <strong>{c.label} · {c.width}px</strong>
    {c.note && <div>{c.note}</div>}
    <div style={{ width: c.width }}>
      <SidebarFooter snapshot={{ spaces, prefs, update, downloads }} activeId="1" renamingSpace={null}
        setRenamingSpace={() => {}} clearToast={() => {}}
        toast={c.toast ? { label: 'Copied link', key: 1, undo: false } : null} />
    </div>
  </section>
}
createRoot(document.querySelector('main')!).render(
  <LazyMotion features={domAnimation}>{cases.map(c => <Example key={c.label} c={c} />)}</LazyMotion>
)
