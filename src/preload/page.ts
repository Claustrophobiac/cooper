import { ipcRenderer, webFrame } from 'electron'

// Non-intrusive main-world hook: captures MediaSession action handlers registered by sites
// (YouTube, Spotify, SoundCloud, Apple Music…) so Cooper's sidebar media player can control them.
void webFrame
  .executeJavaScript(`(() => {
    const KEY = '__cooperMediaHandlers';
    if (window[KEY] || typeof MediaSession === 'undefined') return;
    const map = Object.create(null);
    Object.defineProperty(window, KEY, { value: map, configurable: false, enumerable: false });
    const orig = MediaSession.prototype.setActionHandler;
    if (typeof orig !== 'function') return;
    MediaSession.prototype.setActionHandler = function(action, handler) {
      if (typeof action === 'string') {
        if (typeof handler === 'function') map[action] = handler;
        else delete map[action];
      }
      return orig.call(this, action, handler);
    };
  })()`)
  .catch(() => {})

/**
 * Runs in every web page (isolated world). Tells Cooper when the person
 * really clicked or pressed a key, so script redirects can be told apart
 * from links they followed. Only trusted (real) events count.
 */
const ping = (e: Event) => {
  if (e.isTrusted) ipcRenderer.send('cooper:gesture')
}

function peekableLink(target: EventTarget | null): string | null {
  const el = target instanceof Element ? target : null
  if (!el) return null
  if (el.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')) return null
  const a = el.closest('a[href]') as HTMLAnchorElement | null
  if (!a || !a.href) return null
  let parsed: URL
  try {
    parsed = new URL(a.href, location.href)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  // Pure same-page #hash jump shouldn't open Peek.
  if (
    parsed.hash &&
    parsed.origin === location.origin &&
    parsed.pathname === location.pathname &&
    parsed.search === location.search
  ) {
    return null
  }
  return parsed.href
}

// Shift+Click on a link opens Cooper's Arc-style floating Peek preview.
window.addEventListener(
  'mousedown',
  (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    if (peekableLink(e.target)) e.preventDefault()
  },
  true
)
window.addEventListener(
  'click',
  (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    const url = peekableLink(e.target)
    if (!url) return
    e.preventDefault()
    e.stopImmediatePropagation()
    ipcRenderer.send('cooper:peek-link', url)
  },
  true
)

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

// Report HTML <video> / <audio> lifecycle events (coalesced) so Cooper's sidebar media player stays live.
let mediaPingTimer: ReturnType<typeof setTimeout> | null = null
let pendingMediaEvent = ''
const pingMedia = (e: Event) => {
  const t = e.target
  if (!(t instanceof HTMLMediaElement)) return
  pendingMediaEvent = e.type === 'play' ? 'play' : pendingMediaEvent || e.type
  if (mediaPingTimer) return
  mediaPingTimer = setTimeout(() => {
    const kind = pendingMediaEvent
    pendingMediaEvent = ''
    mediaPingTimer = null
    ipcRenderer.send('cooper:media-event', kind)
  }, 80)
}
for (const ev of ['play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'emptied'] as const) {
  document.addEventListener(ev, pingMedia, true)
}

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
 * the page aside and decides when the fingers lift whether it goes.
 * Not when something under the pointer can scroll that way (a carousel, a
 * wide table) or the page took the wheel itself (maps, editors).
 */
let swipeOn = false
let swipeBlocked = false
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
    ipcRenderer.send('cooper:swipe', e.deltaX)
  },
  { passive: true }
)
