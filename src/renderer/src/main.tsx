import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DownloadsPage } from './DownloadsPage'
import { FindBar } from './Find'
import { LinkPeek } from './LinkPeek'
import { Palette } from './Palette'
import { LinkHint, LoadBar, ResizeTip } from './ResizeTip'
import { SettingsView } from './SettingsView'
import { SwipeBubble } from './SwipeBubble'
import './styles.css'

// One bundle, several views: the sidebar, or an overlay picked by the URL hash.
const view = location.hash.slice(1)
const overlays: Record<string, () => ReactNode> = {
  palette: () => <Palette />,
  find: () => <FindBar />,
  settings: () => <SettingsView />,
  downloads: () => <DownloadsPage />,
  tip: () => <ResizeTip />,
  swipe: () => <SwipeBubble />,
  'link-hint': () => <LinkHint />,
  'load-bar': () => <LoadBar />,
  peek: () => <LinkPeek />
}
if (overlays[view]) document.documentElement.dataset.view = 'overlay'

createRoot(document.getElementById('root')!).render(<StrictMode>{overlays[view]?.() ?? <App />}</StrictMode>)
