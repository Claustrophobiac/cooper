import './reader'
import { holdsDraft } from './drafts'
import { contextBridge, ipcRenderer, webFrame } from 'electron'
import {
  canTriggerAutofill,
  isSafeFormAction,
  readDocumentBaseURI,
  readFormMethod,
  readFormTarget,
  resolveSafeFormUrl,
  safeQueryAll
} from './form-safety'
import { hasPrimaryMod, isMac } from '../shared/platform'

// Report undecided permissions as "prompt" instead of "denied" (Electron's sync
// permission check handler can only return a boolean).
try {
  const queryableKinds = new Set(['camera', 'microphone', 'geolocation', 'clipboard'])
  contextBridge.executeInMainWorld({
    func: (askState: (kind: string) => Promise<string>) => {
      if (typeof Permissions === 'undefined' || !Permissions.prototype) return
      const orig = Permissions.prototype.query
      if (typeof orig !== 'function') return
      const mapped: Record<string, string> = {
        camera: 'camera',
        microphone: 'microphone',
        geolocation: 'geolocation',
        'clipboard-read': 'clipboard'
      }
      function query(this: Permissions, permissionDesc: PermissionDescriptor) {
        const res = orig.apply(this, arguments as unknown as [PermissionDescriptor])
        let kind: string | undefined
        try {
          const name = permissionDesc && typeof permissionDesc === 'object' ? permissionDesc.name : undefined
          if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(mapped, name)) {
            kind = mapped[name]
          }
        } catch {
          return res
        }
        if (!kind) return res
        return res.then((status) => {
          if (!status || status.state !== 'denied') return status
          return askState(kind!).then(
            (state) => {
              if (state === 'prompt') {
                try {
                  Object.defineProperty(status, 'state', {
                    get: () => 'prompt',
                    enumerable: true,
                    configurable: true
                  })
                } catch {}
              }
              return status
            },
            () => status
          )
        })
      }
      Object.defineProperty(query, 'toString', {
        value: () => 'function query() { [native code] }',
        configurable: true
      })
      Object.defineProperty(Permissions.prototype, 'query', {
        value: query,
        writable: true,
        enumerable: true,
        configurable: true
      })
    },
    args: [
      (kind: unknown) =>
        typeof kind === 'string' && queryableKinds.has(kind)
          ? (ipcRenderer.invoke('cooper:permission-state', kind) as Promise<string>)
          : Promise.resolve('denied')
    ]
  })
} catch {
  // Ignore if main world execution is unavailable.
}

// Apply page-level privacy flags (GPC + Passkeys toggle) and MediaSession hook in a single main-world script.
{
  let flags: { gpc?: boolean; allowPasskeys?: boolean } | null = null
  try {
    flags = ipcRenderer.sendSync('cooper:page-flags') as { gpc?: boolean; allowPasskeys?: boolean } | null
  } catch {
    // Ignore if main IPC is unavailable.
  }
  const parts: string[] = [
    `const KEY = '__cooperMediaHandlers';
    if (!window[KEY] && typeof MediaSession !== 'undefined') {
      const map = Object.create(null);
      Object.defineProperty(window, KEY, { value: map, configurable: false, enumerable: false });
      const orig = MediaSession.prototype.setActionHandler;
      if (typeof orig === 'function') {
        MediaSession.prototype.setActionHandler = function(action, handler) {
          if (typeof action === 'string') {
            if (typeof handler === 'function') map[action] = handler;
            else delete map[action];
          }
          return orig.call(this, action, handler);
        };
      }
    }`
  ]
  if (flags?.gpc) {
    parts.push(`try {
      Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
        get: () => true,
        configurable: true,
        enumerable: true
      });
    } catch {}`)
  }
  if (flags?.allowPasskeys === false) {
    parts.push(`try {
      const creds = navigator.credentials;
      if (creds) {
        const block = (orig) => function(options) {
          if (options && 'publicKey' in options) {
            return Promise.reject(new DOMException('Passkeys are disabled in Cooper settings.', 'NotAllowedError'));
          }
          return orig.apply(this, arguments);
        };
        if (typeof creds.get === 'function') creds.get = block(creds.get);
        if (typeof creds.create === 'function') creds.create = block(creds.create);
      }
    } catch {}`)
  }
  void webFrame.executeJavaScript(`(() => { ${parts.join('\n')} })()`).catch(() => {})
}

/**
 * Runs in every web page (isolated world). Tells Cooper when the person
 * really clicked or pressed a key, so script redirects can be told apart
 * from links they followed. Only trusted (real) events count.
 */
let lastGestureAt = 0
const ping = (e: Event) => {
  if (!e.isTrusted) return
  const now = performance.now()
  if (now - lastGestureAt < 200) return
  lastGestureAt = now
  ipcRenderer.send('cooper:gesture')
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

// Decide before a site router handles a plain link. Leave modifier clicks, popups,
// downloads, form actions and controls with their native handlers.
function openDestination(url: string, e: Event): void {
  const result = ipcRenderer.sendSync('cooper:destination', url)
  if (!result) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (result === 'pause') {
    // Pause the primary player, leaving unrelated audio and floating video alone.
    const playing = [...document.querySelectorAll('video')].filter(video =>
      !video.paused && !video.ended && video !== document.pictureInPictureElement
    )
    playing.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]?.pause()
  }
}

/** The ordinary link under an event, where it goes, and whether it asks for a new tab. */
function plainLink(e: Event): { link: HTMLAnchorElement; url: string; newTab: boolean } | null {
  const target = e.composedPath()[0]
  if (!(target instanceof Element) || target.closest('button,input,select,textarea,[contenteditable],[role="button"],[role="tab"],[aria-expanded]')) return null
  const link = target.closest('a[href]')
  if (!(link instanceof HTMLAnchorElement) || link.matches('[download],[ping],[data-method],[data-turbo-method],[data-confirm]')) return null
  const frame = (link.target || document.querySelector('base')?.target || '_self').toLowerCase()
  if (frame !== '_self' && frame !== '_blank') return null
  const url = peekableLink(target)
  return url && url !== location.href ? { link, url, newTab: frame === '_blank' } : null
}

window.addEventListener('click', (e) => {
  if (!e.isTrusted || !e.cancelable || e.defaultPrevented || e.button || e.metaKey || e.shiftKey || e.ctrlKey || e.altKey) return
  const found = plainLink(e)
  if (found && !found.newTab) openDestination(found.url, e)
}, true)

// ⌘-click (Ctrl-click elsewhere) stays on this page where a plain click would open a new one.
window.addEventListener('click', (e) => {
  if (!e.isTrusted || !e.cancelable || e.defaultPrevented || e.button || e.shiftKey || e.altKey) return
  if (!hasPrimaryMod(e) || (isMac() ? e.ctrlKey : e.metaKey)) return
  const found = plainLink(e)
  if (!found || !ipcRenderer.sendSync('cooper:mod-click-stays', found.url)) return
  e.preventDefault()
  e.stopImmediatePropagation()
  // After this event, so Chromium doesn't apply the held key to the new click.
  // Clicking the link lets sites that update without a reload handle it themselves.
  setTimeout(() => {
    if (found.newTab || !found.link.isConnected) location.assign(found.url)
    else found.link.click()
  })
}, true)

// The label by the cursor needs to know whether the link under it is one of those.
let hoveredPlainLink = ''
window.addEventListener('mouseover', (e) => {
  if (!e.isTrusted) return
  const url = plainLink(e)?.url ?? ''
  if (url === hoveredPlainLink) return
  hoveredPlainLink = url
  ipcRenderer.send('cooper:plain-link', url)
}, { capture: true, passive: true })

window.addEventListener('submit', (e) => {
  const form = e.target
  if (!e.isTrusted || !e.cancelable || e.defaultPrevented || !(form instanceof HTMLFormElement)) return
  if (!navigator.userActivation.isActive || readFormMethod(form, e.submitter) !== 'get') return
  const frame = readFormTarget(form, e.submitter) || document.querySelector('base')?.target
  if ((frame && frame !== '_self') || form.querySelector('input[type=password], input[type=file]')) return
  if (e.submitter?.matches('[formmethod],[formaction],[formtarget]')) return
  if (!safeQueryAll(form, 'input[name=q],input[name=search_query],input[name=query],input[type=search]').length) return
  const url = resolveSafeFormUrl(form, location.href, e.submitter, readDocumentBaseURI(document, location.href))
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== location.origin) return
  url.search = ''
  for (const [key, value] of new FormData(form, e.submitter)) {
    if (typeof value !== 'string' || /token|password|secret/i.test(key)) return
    url.searchParams.append(key, value)
  }
  openDestination(url.href, e)
}, true)

document.addEventListener('ended', (e) => {
  if (e.isTrusted && e.target instanceof HTMLVideoElement) ipcRenderer.send('cooper:video-ended')
}, true)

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

// Lets Cooper drop a ⌘/⇧ it still thinks is held because the key-up went elsewhere.
let lastModifiersAt = 0
window.addEventListener(
  'mousemove',
  (e) => {
    if (!e.isTrusted || ((e.metaKey || e.ctrlKey) && e.shiftKey)) return
    const now = performance.now()
    if (now - lastModifiersAt < 200) return
    lastModifiersAt = now
    ipcRenderer.send('cooper:modifiers', { meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey })
  },
  { capture: true, passive: true }
)

window.addEventListener('pointerdown', ping, { capture: true, passive: true })
window.addEventListener('submit', ping, { capture: true, passive: true })
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Enter') ping(e)
    else if (e.key === ' ') {
      const t = e.target as HTMLElement | null
      if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA' && !t.isContentEditable)) ping(e)
    }
  },
  { capture: true, passive: true }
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
 * The page passes a sideways swipe's movement on to Cooper, which brings in
 * a bubble and decides when the fingers lift whether it goes.
 * Not when something under the pointer can scroll that way (a carousel, a
 * wide table) or the page took the wheel itself (maps, editors).
 */
let swipeOn = false
let swipeBlocked = false
let lastWheelTs = 0
// Movement so far while it's unclear which way the gesture is headed.
let swipeX = 0
let swipeY = 0

function canScrollX(from: EventTarget | null, dx: number): boolean {
  for (let el = from instanceof Element ? from : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    const scrollable = el === document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(el).overflowX)
    if (!scrollable) continue
    if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
  }
  return false
}

window.addEventListener(
  'wheel',
  (e) => {
    if (!e.isTrusted || e.ctrlKey) return
    const now = performance.now()
    if (now - lastWheelTs > 160) {
      swipeOn = false
      swipeBlocked = false
      swipeX = swipeY = 0
    }
    lastWheelTs = now
    if (swipeBlocked) return
    if (!swipeOn) {
      swipeX += e.deltaX
      swipeY += Math.abs(e.deltaY)
      if (Math.abs(swipeX) <= swipeY * 1.5) {
        // A mostly vertical gesture never turns into a swipe.
        if (swipeY > 4) swipeBlocked = true
        return
      }
      // Check from the first step: a carousel may reach its end before it's clear.
      if (e.defaultPrevented || canScrollX(e.target, swipeX)) {
        swipeBlocked = true
        return
      }
      // A stray sideways pixel at the start of a vertical scroll isn't a swipe.
      if (Math.abs(swipeX) < 6) return
      swipeOn = true
    }
    ipcRenderer.send('cooper:swipe', e.deltaX)
  },
  { passive: true }
)

// ── Password & contact autofill + login capture ──

interface ContactProfile {
  fullName: string
  email: string
  phone: string
  street: string
  city: string
  postalCode: string
  country: string
}

type AutofillApplyPayload =
  | { token: number; kind: 'credential'; username: string; password: string }
  | { token: number; kind: 'generated'; password: string }
  | { token: number; kind: 'contact'; contact: ContactProfile; fieldKind: keyof ContactProfile }

const nativeInputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set

function setInputValue(el: HTMLInputElement, value: string): void {
  if (!value) return
  if (nativeInputValueSetter) nativeInputValueSetter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function isVisibleInput(el: HTMLInputElement): boolean {
  if (el.disabled || el.readOnly || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  const r = el.getBoundingClientRect()
  if (r.width <= 12 || r.height <= 12) return false
  // Refuse off-screen inputs (e.g. -9999px honeypot fields) from autofill.
  return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth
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

function isNewPasswordInput(el: HTMLInputElement, hints = fieldHints(el)): boolean {
  if (el.type !== 'password') return false
  if (hints.includes('current-password')) return false
  return /new[-_ ]?pass|repeat[-_ ]?pass/.test(hints) || hints.includes('new-password') || hints.includes('confirm') || hints.includes('signup') || hints.includes('register')
}

function isUsernameInput(el: HTMLInputElement, hints = fieldHints(el)): boolean {
  if (el.type !== 'text' && el.type !== 'email') return false
  return (
    hints.includes('username') ||
    hints.includes('email') ||
    hints.includes('login') ||
    hints.includes('userid') ||
    hints.includes('account')
  )
}

function contactKindOf(el: HTMLInputElement, hints = fieldHints(el)): keyof ContactProfile | null {
  if (el.type === 'password' || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') return null
  const ac = (el.autocomplete || '').toLowerCase()
  if (el.type === 'email' || ac.includes('email') || /\be-?mail\b/.test(hints)) return 'email'
  if (el.type === 'tel' || ac.includes('tel') || /\b(phone|mobile|tel)\b/.test(hints)) return 'phone'
  if (ac.includes('postal-code') || /\b(zip|postal|postcode)\b/.test(hints)) return 'postalCode'
  if (ac.includes('street-address') || ac.includes('address-line1') || /\b(street|address)\b/.test(hints)) return 'street'
  if (ac.includes('address-level2') || /\bcity\b/.test(hints)) return 'city'
  if (ac.includes('country') || /\bcountry\b/.test(hints)) return 'country'
  if (ac === 'name' || /\b(full.?name|your.?name)\b/.test(hints)) return 'fullName'
  return null
}

function findScopeInputs(el: HTMLInputElement): HTMLInputElement[] {
  const root: Document | Element = el.form ?? document
  return safeQueryAll<HTMLInputElement>(root, 'input').filter(isVisibleInput)
}

function findPairedUsername(pwInput: HTMLInputElement): HTMLInputElement | null {
  const root: Document | Element = pwInput.form ?? document
  const raw = safeQueryAll<HTMLInputElement>(root, 'input')
  let idx = -1
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === pwInput) {
      idx = i
      break
    }
  }
  let found: HTMLInputElement | null = null
  for (let i = idx - 1; i >= 0; i--) {
    const cand = raw[i]
    if ((cand.type === 'email' || cand.type === 'text' || cand.type === 'tel') && isVisibleInput(cand)) {
      found = cand
      break
    }
  }
  if (!found) {
    for (let i = 0; i < raw.length; i++) {
      const x = raw[i]
      if (x !== pwInput && isUsernameInput(x) && isVisibleInput(x)) {
        found = x
        break
      }
    }
  }
  return found
}

function findPairedPassword(userInput: HTMLInputElement): HTMLInputElement | null {
  const root: Document | Element = userInput.form ?? document
  const raw = safeQueryAll<HTMLInputElement>(root, 'input[type="password"]')
  if (raw.length === 0) return null
  for (let i = 0; i < raw.length; i++) {
    const cand = raw[i] as HTMLInputElement
    if (isVisibleInput(cand) && !isNewPasswordInput(cand)) return cand
  }
  return null
}

// Main-process autofill overlay state (no popover DOM is ever injected into the page)
let autofillTarget: HTMLInputElement | null = null
let autofillToken = 0
let autofillOpenToken = 0
let autofillDismissAttached = false
let lastPointerOnInput: { target: HTMLInputElement; at: number } | null = null
let lastTrustedTabAt = 0

const onAutofillMouseDown = (e: MouseEvent) => {
  if (autofillOpenToken && e.target !== autofillTarget) hideAutofill()
}
const onAutofillScroll = () => {
  if (autofillOpenToken) hideAutofill()
}

function clearAutofillState(): void {
  autofillOpenToken = 0
  autofillTarget = null
  if (autofillDismissAttached) {
    autofillDismissAttached = false
    window.removeEventListener('mousedown', onAutofillMouseDown, true)
    window.removeEventListener('scroll', onAutofillScroll, true)
    window.removeEventListener('resize', onAutofillScroll)
  }
}

function hideAutofill(): void {
  const token = autofillOpenToken
  clearAutofillState()
  if (token) ipcRenderer.send('cooper:autofill-close', token)
}

ipcRenderer.on('cooper:vault-locked', () => clearAutofillState())
ipcRenderer.on('cooper:autofill-closed', (_e, token: unknown) => {
  if (token === autofillOpenToken) clearAutofillState()
})

ipcRenderer.on('cooper:autofill-apply', (_e, raw: unknown) => {
  const payload = raw as AutofillApplyPayload | null
  const target = autofillTarget
  if (!payload || payload.token !== autofillOpenToken || !target || !target.isConnected || !isVisibleInput(target)) {
    clearAutofillState()
    return
  }
  clearAutofillState()
  const baseURI = readDocumentBaseURI(document, location.href)
  if (payload.kind === 'credential') {
    if (!isSafeFormAction(target.form, location.href, { requireHttps: true, documentBaseURI: baseURI })) return
    if (isPasswordInput(target)) {
      const userEl = findPairedUsername(target)
      if (userEl && payload.username) setInputValue(userEl, payload.username)
      if (target.type === 'password' && !isNewPasswordInput(target)) setInputValue(target, payload.password)
    } else {
      if (payload.username) setInputValue(target, payload.username)
      const pwEl = findPairedPassword(target)
      if (pwEl) setInputValue(pwEl, payload.password)
    }
    return
  }
  if (payload.kind === 'generated') {
    if (!payload.password || !isNewPasswordInput(target)) return
    if (!isSafeFormAction(target.form, location.href, { requireHttps: true, documentBaseURI: baseURI })) return
    const inputs = target.form ? findScopeInputs(target).filter(x => isNewPasswordInput(x)) : [target]
    for (const pwEl of inputs) setInputValue(pwEl, payload.password)
    return
  }
  if (payload.kind === 'contact') {
    if (!isSafeFormAction(target.form, location.href, { requireHttps: false, documentBaseURI: baseURI })) return
    const c = payload.contact
    const inputs = findScopeInputs(target)
    let filledAny = false
    for (const inp of inputs) {
      const k = contactKindOf(inp)
      if (k && c[k]) {
        setInputValue(inp, c[k])
        filledAny = true
      }
    }
    if (!filledAny && c[payload.fieldKind]) setInputValue(target, c[payload.fieldKind])
  }
})

function hasDirectFieldInteraction(target: HTMLInputElement, now = performance.now()): boolean {
  if (lastPointerOnInput && lastPointerOnInput.target === target && now - lastPointerOnInput.at <= 500) {
    return true
  }
  return now - lastTrustedTabAt <= 250
}

function triggerAutofill(target: HTMLInputElement, eventTrusted: boolean, directClick = false): void {
  // Returning focus from the autofill overlay / Touch ID back to the same pending field
  // must NOT tear down the pending token before `cooper:autofill-apply` lands.
  if (autofillOpenToken && target === autofillTarget) return
  hideAutofill()
  if (!canTriggerAutofill({
    eventTrusted,
    userActivationActive: navigator.userActivation.isActive,
    documentHasFocus: document.hasFocus(),
    fieldDirectlyInteracted: directClick || hasDirectFieldInteraction(target)
  })) return
  if (!isVisibleInput(target) || document.activeElement !== target) return

  const baseURI = readDocumentBaseURI(document, location.href)
  const isPw = isPasswordInput(target)
  const hints = fieldHints(target)
  const isNewPw = isPw && isNewPasswordInput(target, hints)
  const isUser = !isPw && isUsernameInput(target, hints)
  const allowLogin =
    (isPw || isUser) && isSafeFormAction(target.form, location.href, { requireHttps: true, documentBaseURI: baseURI })
  const rawContactKind = !isPw ? contactKindOf(target, hints) : null
  const contactKind =
    rawContactKind && isSafeFormAction(target.form, location.href, { requireHttps: false, documentBaseURI: baseURI })
      ? rawContactKind
      : null
  if (!allowLogin && !contactKind) return

  const hasPairedPw = allowLogin && isUser && findPairedPassword(target) !== null
  const rect = target.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  const token = ++autofillToken
  autofillOpenToken = token
  autofillTarget = target
  if (!autofillDismissAttached) {
    autofillDismissAttached = true
    window.addEventListener('mousedown', onAutofillMouseDown, true)
    window.addEventListener('scroll', onAutofillScroll, { passive: true, capture: true })
    window.addEventListener('resize', onAutofillScroll, { passive: true })
  }
  ipcRenderer.send('cooper:autofill-open', {
    token,
    rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    allowLogin,
    isPw,
    isNewPw,
    isUser,
    hasPairedPw,
    contactKind
  })
}

// Record direct trusted pointer/Tab gestures so script-driven `el.focus()` after an unrelated click is rejected.
window.addEventListener('pointerdown', e => {
  if (!e.isTrusted || e.button !== 0) return
  const target = e.composedPath()[0]
  lastPointerOnInput = target instanceof HTMLInputElement ? { target, at: performance.now() } : null
}, { capture: true, passive: true })

window.addEventListener('keydown', e => {
  if (e.isTrusted && e.key === 'Tab') lastTrustedTabAt = performance.now()
}, { capture: true, passive: true })

// Only direct trusted interaction can open the autofill overlay; programmatic focus() is ignored.
window.addEventListener('focusin', e => {
  if (e.target instanceof HTMLInputElement) triggerAutofill(e.target, e.isTrusted)
}, true)

// Clicking an already-focused field (such as `<input autofocus>` on load) opens autofill explicitly.
window.addEventListener('mousedown', e => {
  if (!e.isTrusted || e.button !== 0 || !(e.target instanceof HTMLInputElement)) return
  if (e.target === document.activeElement && e.target !== autofillTarget) {
    triggerAutofill(e.target, true, true)
  }
}, true)

window.addEventListener('submit', e => {
  hideAutofill()
  if (!e.isTrusted || !navigator.userActivation.isActive || !(e.target instanceof HTMLFormElement)) return
  const baseURI = readDocumentBaseURI(document, location.href)
  if (!isSafeFormAction(e.target, location.href, { requireHttps: true, submitter: e.submitter, documentBaseURI: baseURI })) return
  const fields = safeQueryAll<HTMLInputElement>(e.target, 'input').filter(x => x.type === 'password' && x.value && !x.disabled)
  const next = fields.filter(x => isNewPasswordInput(x))
  if (next.length && next.some(x => x.value !== next[0].value)) return
  const pw = next[0] ?? (fields.length === 1 ? fields[0] : null)
  if (!pw || location.protocol !== 'https:') return
  const username = findPairedUsername(pw)?.value.trim() ?? ''
  ipcRenderer.send('cooper:login-submitted', { username, password: pw.value })
}, true)

window.addEventListener('pagehide', hideAutofill)

// A trusted edit is a conservative reason to keep this document until navigation.
// Report only the first edit, without inspecting or serializing the field value.
let reportedEdit = false
const editedFields = new Set<HTMLElement>()
function reportEdit(event: Event): void {
  if (!event.isTrusted) return
  const target = event.composedPath()[0]
  if (!(target instanceof HTMLElement) || !(target.isContentEditable || target.matches('input, textarea, select'))) return
  editedFields.add(target)
  if (reportedEdit) return
  reportedEdit = true
  ipcRenderer.send('cooper:editing', true)
}
// Asked while the page is in the background: a sent message or a search needn't keep it loaded.
ipcRenderer.on('cooper:check-drafts', () => {
  if (!reportedEdit) return
  for (const field of editedFields) if (holdsDraft(field)) return
  editedFields.clear()
  reportedEdit = false
  ipcRenderer.send('cooper:editing', false)
})
window.addEventListener('input', reportEdit, true)
window.addEventListener('change', reportEdit, true)
