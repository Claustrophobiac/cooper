import { ipcRenderer } from 'electron'

/**
 * Runs in every web page (isolated world). Tells Cooper when the person
 * really clicked or pressed a key, so script redirects can be told apart
 * from links they followed. Only trusted (real) events count.
 */
const ping = (e: Event) => {
  if (e.isTrusted) ipcRenderer.send('cooper:gesture')
}

window.addEventListener('pointerdown', ping, true)
window.addEventListener('submit', ping, true)
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Enter' || e.key === ' ') ping(e)
  },
  true
)
// Clicks inside iframes (e.g. "Sign in with Google" buttons) blur this window.
window.addEventListener('blur', (e) => {
  if (document.activeElement?.tagName === 'IFRAME') ping(e)
})

// Report scroll position (throttled) so an unloaded page can come back to it.
let scrollTimer: ReturnType<typeof setTimeout> | null = null
window.addEventListener(
  'scroll',
  () => {
    if (scrollTimer) return
    scrollTimer = setTimeout(() => {
      scrollTimer = null
      ipcRenderer.send('cooper:scroll', Math.round(window.scrollY))
    }, 400)
  },
  { passive: true }
)
