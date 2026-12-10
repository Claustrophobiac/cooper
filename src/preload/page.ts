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

/**
 * Two-finger swipe left/right goes back/forward, like Chrome and Safari.
 * Only when nothing under the pointer can scroll that way (a carousel, a wide
 * table) and the page didn't take the wheel itself (maps, editors).
 * One step per gesture; it re-arms once the wheel (and its momentum) goes quiet.
 */
let swipeAcc = 0
let swipeDone = false
let swipeBlocked = false
let swipeQuiet: ReturnType<typeof setTimeout> | null = null

function canScrollX(from: EventTarget | null, dx: number): boolean {
  for (let el = from instanceof Element ? from : null; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    const scrollable =
      el === document.scrollingElement || /(auto|scroll)/.test(style.overflowX)
    if (!scrollable || el.scrollWidth <= el.clientWidth) continue
    if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
  }
  return false
}

window.addEventListener(
  'wheel',
  (e) => {
    if (!e.isTrusted || e.ctrlKey) return
    if (swipeQuiet) clearTimeout(swipeQuiet)
    swipeQuiet = setTimeout(() => {
      swipeAcc = 0
      swipeDone = false
      swipeBlocked = false
    }, 250)
    if (swipeDone || swipeBlocked) return
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5
    if (!sideways) {
      // A mostly vertical gesture never turns into a swipe.
      if (Math.abs(e.deltaY) > 4) swipeBlocked = true
      return
    }
    if (e.defaultPrevented || canScrollX(e.target, e.deltaX)) {
      swipeBlocked = true
      return
    }
    swipeAcc += e.deltaX
    if (Math.abs(swipeAcc) > 140) {
      swipeDone = true
      // Fingers moving right scroll content right (deltaX < 0): back.
      ipcRenderer.send('cooper:swipe', swipeAcc < 0 ? 'back' : 'forward')
    }
  },
  { passive: true }
)
