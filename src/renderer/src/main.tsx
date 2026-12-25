import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

// One HTML shell, code-split views: each overlay only loads its own JS chunk.
const view = location.hash.slice(1)
const loaders: Record<string, () => Promise<ReactNode>> = {
  'tab-cycle': () => import('./TabSwitcher').then((m) => <m.TabSwitcher />),
  'path-menu': () => import('./PathMenu').then((m) => <m.PathMenu />),
  'row-card': () => import('./RowCard').then((m) => <m.RowCard />),
  palette: () => import('./Palette').then((m) => <m.Palette />),
  find: () => import('./Find').then((m) => <m.FindBar />),
  'password-prompt': () => import('./PasswordManager').then((m) => <m.PasswordPrompt />),
  autofill: () => import('./AutofillMenu').then((m) => <m.AutofillMenu />),
  'tls-error': () => import('./TlsErrorView').then((m) => <m.TlsErrorView />),
  'fullscreen-notice': () => import('./FullscreenNotice').then((m) => <m.FullscreenNotice />),
  settings: () => import('./SettingsView').then((m) => <m.SettingsView />),
  welcome: () => import('./WelcomeView').then((m) => <m.WelcomeView />),
  downloads: () => import('./DownloadsPage').then((m) => <m.DownloadsPage />),
  tip: () => import('./ResizeTip').then((m) => <m.ResizeTip />),
  swipe: () => import('./SwipeBubble').then((m) => <m.SwipeBubble />),
  'link-hint': () => import('./ResizeTip').then((m) => <m.LinkHint />),
  peek: () => import('./LinkPeek').then((m) => <m.LinkPeek />),
  pip: () => import('./FloatingVideo').then((m) => <m.FloatingVideoOverlay />),
  'pip-placeholder': () => import('./FloatingVideo').then((m) => <m.FloatingVideoPlaceholder />),
  'win-controls': () => import('./WinControls').then((m) => <m.WinControls />)
}
document.documentElement.dataset.view = loaders[view] ? 'overlay' : 'sidebar'
document.documentElement.dataset.platform = window.cooper?.platform ?? 'darwin'

const load = loaders[view] ?? (() => import('./App').then((m) => <m.App />))
void load()
  .then((node) => {
    createRoot(document.getElementById('root')!).render(<StrictMode>{node}</StrictMode>)
  })
  .catch((err) => {
    console.error('[cooper] failed to load view:', view || 'sidebar', err)
  })
