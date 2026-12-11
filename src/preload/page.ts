import { ipcRenderer, webFrame } from 'electron'

// Apply page-level privacy flags (Global Privacy Control + Passkeys toggle) before page scripts run.
try {
  const flags = ipcRenderer.sendSync('cooper:page-flags') as { gpc?: boolean; allowPasskeys?: boolean } | null
  if (flags?.gpc) {
    void webFrame
      .executeJavaScript(`(() => {
        try {
          Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
            get: () => true,
            configurable: true,
            enumerable: true
          });
        } catch {}
      })()`)
      .catch(() => {})
  }
  if (flags?.allowPasskeys === false) {
    void webFrame
      .executeJavaScript(`(() => {
        try {
          const creds = navigator.credentials;
          if (!creds) return;
          const block = (orig) => function(options) {
            if (options && 'publicKey' in options) {
              return Promise.reject(new DOMException('Passkeys are disabled in Cooper settings.', 'NotAllowedError'));
            }
            return orig.apply(this, arguments);
          };
          if (typeof creds.get === 'function') creds.get = block(creds.get);
          if (typeof creds.create === 'function') creds.create = block(creds.create);
        } catch {}
      })()`)
      .catch(() => {})
  }
} catch {
  // Ignore if main IPC is unavailable.
}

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

// ── Password & contact autofill + login capture ──

interface AutofillAccount {
  id: string
  username: string
  host: string
}
interface ContactProfile {
  fullName: string
  email: string
  phone: string
  street: string
  city: string
  postalCode: string
  country: string
}
interface AutofillQuery {
  accounts: AutofillAccount[]
  contact: ContactProfile | null
  allowGenerate: boolean
}

const nativeInputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set

function setInputValue(el: HTMLInputElement, value: string): void {
  if (!value) return
  if (nativeInputValueSetter) nativeInputValueSetter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function isVisibleInput(el: HTMLInputElement): boolean {
  if (el.disabled || el.readOnly) return false
  const r = el.getBoundingClientRect()
  return r.width > 12 && r.height > 12
}

function fieldHints(el: HTMLInputElement): string {
  return [el.autocomplete, el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.type]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isPasswordInput(el: HTMLInputElement): boolean {
  return el.type === 'password'
}

function isNewPasswordInput(el: HTMLInputElement): boolean {
  if (el.type !== 'password') return false
  const h = fieldHints(el)
  return h.includes('new-password') || h.includes('confirm') || h.includes('signup') || h.includes('register')
}

function isUsernameInput(el: HTMLInputElement): boolean {
  if (el.type !== 'text' && el.type !== 'email') return false
  const h = fieldHints(el)
  return (
    h.includes('username') ||
    h.includes('email') ||
    h.includes('login') ||
    h.includes('userid') ||
    h.includes('account')
  )
}

function contactKindOf(el: HTMLInputElement): keyof ContactProfile | null {
  if (el.type === 'password' || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') return null
  const ac = (el.autocomplete || '').toLowerCase()
  const h = fieldHints(el)
  if (el.type === 'email' || ac.includes('email') || /\be-?mail\b/.test(h)) return 'email'
  if (el.type === 'tel' || ac.includes('tel') || /\b(phone|mobile|tel)\b/.test(h)) return 'phone'
  if (ac.includes('postal-code') || /\b(zip|postal|postcode)\b/.test(h)) return 'postalCode'
  if (ac.includes('street-address') || ac.includes('address-line1') || /\b(street|address)\b/.test(h)) return 'street'
  if (ac.includes('address-level2') || /\bcity\b/.test(h)) return 'city'
  if (ac.includes('country') || /\bcountry\b/.test(h)) return 'country'
  if (ac === 'name' || /\b(full.?name|your.?name)\b/.test(h)) return 'fullName'
  return null
}

function findScopeInputs(el: HTMLInputElement): HTMLInputElement[] {
  const root: ParentNode = el.form ?? document
  return Array.from(root.querySelectorAll('input')).filter(isVisibleInput)
}

function findPairedUsername(pwInput: HTMLInputElement): HTMLInputElement | null {
  const inputs = findScopeInputs(pwInput)
  const idx = inputs.indexOf(pwInput)
  for (let i = idx - 1; i >= 0; i--) {
    const cand = inputs[i]
    if (cand.type === 'email' || cand.type === 'text' || cand.type === 'tel') return cand
  }
  return inputs.find((x) => x !== pwInput && isUsernameInput(x)) ?? null
}

function findPairedPassword(userInput: HTMLInputElement): HTMLInputElement | null {
  const inputs = findScopeInputs(userInput)
  const idx = inputs.indexOf(userInput)
  for (let i = idx + 1; i < inputs.length; i++) {
    if (inputs[i].type === 'password') return inputs[i]
  }
  return inputs.find((x) => x.type === 'password') ?? null
}

// Shadow DOM autofill popover
let autofillHost: HTMLDivElement | null = null
let autofillTarget: HTMLInputElement | null = null

function hideAutofill(): void {
  if (autofillHost) {
    autofillHost.remove()
    autofillHost = null
  }
  autofillTarget = null
}

interface MenuItem {
  title: string
  subtitle?: string
  action: () => void
}

function showAutofillMenu(target: HTMLInputElement, items: MenuItem[]): void {
  hideAutofill()
  if (items.length === 0 || !document.documentElement) return
  autofillTarget = target

  const rect = target.getBoundingClientRect()
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.style.left = `${Math.max(8, Math.min(window.innerWidth - 268, rect.left))}px`
  host.style.top = `${Math.min(window.innerHeight - 160, rect.bottom + 4)}px`
  host.style.width = `${Math.max(220, Math.min(320, rect.width))}px`
  host.style.zIndex = '2147483647'
  host.style.pointerEvents = 'auto'

  const shadow = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    .box {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      background: #ffffff;
      color: #1c1c1e;
      border-radius: 10px;
      padding: 4px;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1), 0 10px 28px rgba(0, 0, 0, 0.18);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    @media (prefers-color-scheme: dark) {
      .box {
        background: #232325;
        color: #f2f2f4;
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 12px 32px rgba(0, 0, 0, 0.5);
      }
      .sub { color: #9c9ca4; }
      .item:hover { background: rgba(255, 255, 255, 0.09); }
    }
    .item {
      all: unset;
      box-sizing: border-box;
      width: 100%;
      padding: 6px 9px;
      border-radius: 7px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .item:hover { background: rgba(0, 0, 0, 0.06); }
    .title { font-size: 12.5px; font-weight: 500; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { font-size: 11px; color: #6e6e73; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `
  const box = document.createElement('div')
  box.className = 'box'

  for (const item of items) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'item'
    const t = document.createElement('span')
    t.className = 'title'
    t.textContent = item.title
    btn.appendChild(t)
    if (item.subtitle) {
      const sub = document.createElement('span')
      sub.className = 'sub'
      sub.textContent = item.subtitle
      btn.appendChild(sub)
    }
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      hideAutofill()
      item.action()
    })
    box.appendChild(btn)
  }

  shadow.appendChild(style)
  shadow.appendChild(box)
  document.documentElement.appendChild(host)
  autofillHost = host
}

async function handleFocusForAutofill(target: HTMLInputElement): Promise<void> {
  if (!isVisibleInput(target)) return
  const isPw = isPasswordInput(target)
  const isUser = !isPw && isUsernameInput(target)
  const contactKind = !isPw ? contactKindOf(target) : null
  if (!isPw && !isUser && !contactKind) return

  const data = (await ipcRenderer.invoke('cooper:autofill-query')) as AutofillQuery | null
  if (!data || document.activeElement !== target) return

  const items: MenuItem[] = []
  const hasLoginContext = isPw || (isUser && (findPairedPassword(target) !== null || data.accounts.length > 0))

  if (hasLoginContext) {
    for (const acc of data.accounts.slice(0, 5)) {
      items.push({
        title: acc.username || acc.host,
        subtitle: `Fill password for ${acc.host}`,
        action: () => {
          void ipcRenderer.invoke('cooper:autofill-fill', acc.id).then((cred: { username: string; password: string } | null) => {
            if (!cred) return
            if (isPw) {
              const userEl = findPairedUsername(target)
              if (userEl && cred.username) setInputValue(userEl, cred.username)
              setInputValue(target, cred.password)
            } else {
              if (cred.username) setInputValue(target, cred.username)
              const pwEl = findPairedPassword(target)
              if (pwEl) setInputValue(pwEl, cred.password)
            }
          })
        }
      })
    }
    if (isNewPasswordInput(target) && data.allowGenerate) {
      items.push({
        title: 'Use strong password',
        subtitle: 'Generate a 20-character random password',
        action: () => {
          void ipcRenderer.invoke('cooper:autofill-generate').then((pw: string) => {
            if (!pw) return
            const inputs = findScopeInputs(target).filter((x) => x.type === 'password')
            for (const pwEl of inputs) setInputValue(pwEl, pw)
            trackDraftPassword(target)
          })
        }
      })
    }
  }

  if (contactKind && data.contact && data.contact[contactKind]) {
    const c = data.contact
    const summary = [c.fullName, c.email, c.phone].filter(Boolean).slice(0, 2).join(' · ')
    items.push({
      title: `Fill ${c[contactKind]}`,
      subtitle: summary ? `Contact details (${summary})` : 'Saved contact details',
      action: () => {
        const inputs = findScopeInputs(target)
        let filledAny = false
        for (const inp of inputs) {
          const k = contactKindOf(inp)
          if (k && c[k]) {
            setInputValue(inp, c[k])
            filledAny = true
          }
        }
        if (!filledAny) setInputValue(target, c[contactKind])
      }
    })
  }

  if (items.length > 0) showAutofillMenu(target, items)
}

// Track entered password credentials for save prompt on submit / navigation
let lastDraftCredential: { username: string; password: string } | null = null
let reportedCredentialKey = ''

function trackDraftPassword(pwInput: HTMLInputElement): void {
  const password = pwInput.value
  if (!password) return
  const userEl = findPairedUsername(pwInput)
  lastDraftCredential = { username: userEl?.value.trim() ?? '', password }
}

function flushSubmittedCredential(form?: HTMLFormElement | null): void {
  let username = ''
  let password = ''
  if (form) {
    const inputs = Array.from(form.querySelectorAll('input'))
    const pw = inputs.find((x) => x.type === 'password' && x.value)
    if (pw) {
      password = pw.value
      const user = findPairedUsername(pw)
      username = user?.value.trim() ?? ''
    }
  }
  if (!password && lastDraftCredential) {
    username = lastDraftCredential.username
    password = lastDraftCredential.password
  }
  if (!password) return
  const key = `${location.origin}|${username}|${password}`
  if (key === reportedCredentialKey) return
  reportedCredentialKey = key
  lastDraftCredential = null
  ipcRenderer.send('cooper:login-submitted', { username, password })
}

window.addEventListener(
  'focusin',
  (e) => {
    if (e.target instanceof HTMLInputElement) void handleFocusForAutofill(e.target)
  },
  true
)

window.addEventListener(
  'input',
  (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'password') {
      trackDraftPassword(e.target)
    }
  },
  true
)

window.addEventListener(
  'submit',
  (e) => {
    hideAutofill()
    if (e.target instanceof HTMLFormElement) flushSubmittedCredential(e.target)
  },
  true
)

window.addEventListener('pagehide', () => {
  hideAutofill()
  if (lastDraftCredential) flushSubmittedCredential(null)
})

window.addEventListener(
  'mousedown',
  (e) => {
    if (autofillHost && e.target !== autofillTarget && e.target !== autofillHost) hideAutofill()
  },
  true
)

window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && autofillHost) hideAutofill()
  },
  true
)

window.addEventListener('scroll', () => autofillHost && hideAutofill(), { passive: true, capture: true })

