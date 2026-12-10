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
 * The page passes a sideways swipe's movement on to Cooper, which slides
 * the page aside and decides when the swipe ends whether it goes.
 * Not when something under the pointer can scroll that way (a carousel, a
 * wide table) or the page took the wheel itself (maps, editors).
 */
let swipeOn = false
let swipeBlocked = false
let swipePeak = 0
let swipeDecay = 0
let swipeQuiet: ReturnType<typeof setTimeout> | null = null

function canScrollX(from: EventTarget | null, dx: number): boolean {
  for (let el = from instanceof Element ? from : null; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    const scrollable = el === document.scrollingElement || /(auto|scroll)/.test(style.overflowX)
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
      swipeOn = false
      swipeBlocked = false
      swipePeak = 0
      swipeDecay = 0
    }, 160)
    if (swipeBlocked) return
    if (!swipeOn) {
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
      swipeOn = true
    }
    ipcRenderer.send('cooper:swipe', { d: e.deltaX })
    // Fingers lifted: what follows is momentum, dying away. Say so, so the
    // step happens on release rather than when the momentum runs out.
    const d = Math.abs(e.deltaX)
    swipePeak = Math.max(swipePeak, d)
    swipeDecay = swipePeak > 8 && d < swipePeak * 0.5 ? swipeDecay + 1 : 0
    if (swipeDecay === 3) ipcRenderer.send('cooper:swipe', { release: true })
  },
  { passive: true }
)
