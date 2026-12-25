let cachedGetAttribute: typeof Element.prototype.getAttribute | null =
  typeof Element !== 'undefined' ? Element.prototype.getAttribute : null
let cachedBaseURIGetter: (() => string) | null =
  typeof Node !== 'undefined'
    ? (Object.getOwnPropertyDescriptor(Node.prototype, 'baseURI')?.get ?? null)
    : null
let cachedElQSA: typeof Element.prototype.querySelectorAll | null =
  typeof Element !== 'undefined' ? Element.prototype.querySelectorAll : null
let cachedDocQSA: typeof Document.prototype.querySelectorAll | null =
  typeof Document !== 'undefined' ? Document.prototype.querySelectorAll : null

function readAttr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null
  if (!cachedGetAttribute && typeof Element !== 'undefined') {
    cachedGetAttribute = Element.prototype.getAttribute
  }
  return cachedGetAttribute ? cachedGetAttribute.call(el, name) : null
}

/** Reads `document.baseURI` through `Node.prototype` to avoid DOM clobbering. */
export function readDocumentBaseURI(doc: Document | null | undefined, fallbackHref: string): string {
  if (!doc) return fallbackHref
  if (!cachedBaseURIGetter && typeof Node !== 'undefined') {
    cachedBaseURIGetter = Object.getOwnPropertyDescriptor(Node.prototype, 'baseURI')?.get ?? null
  }
  try {
    const base = cachedBaseURIGetter ? cachedBaseURIGetter.call(doc) : doc.baseURI
    return typeof base === 'string' && base ? base : fallbackHref
  } catch {
    return fallbackHref
  }
}

/** Runs `querySelectorAll` through native prototypes so `<input name="querySelectorAll">` cannot throw. */
export function safeQueryAll<T extends Element = Element>(
  root: Document | Element,
  selector: string
): T[] {
  if (typeof Document !== 'undefined' && root instanceof Document) {
    if (!cachedDocQSA) cachedDocQSA = Document.prototype.querySelectorAll
    return Array.from(cachedDocQSA.call(root, selector)) as T[]
  }
  if (!cachedElQSA && typeof Element !== 'undefined') {
    cachedElQSA = Element.prototype.querySelectorAll
  }
  if (cachedElQSA) return Array.from(cachedElQSA.call(root as Element, selector)) as T[]
  return Array.from(root.querySelectorAll(selector)) as T[]
}

/** Reads a form's action attribute without triggering DOM clobbering via named inputs (e.g. `<input name="action">`). */
export function readFormAction(form: HTMLFormElement, submitter?: Element | null): string | null {
  const fromSubmitter = readAttr(submitter, 'formaction')
  if (fromSubmitter !== null) return fromSubmitter
  return readAttr(form, 'action')
}

/** Reads a form's HTTP method safely without DOM clobbering via `<input name="method">`. */
export function readFormMethod(form: HTMLFormElement, submitter?: Element | null): string {
  const raw = readAttr(submitter, 'formmethod') ?? readAttr(form, 'method')
  return (raw ?? 'get').trim().toLowerCase() || 'get'
}

/** Reads a form's target safely without DOM clobbering via `<input name="target">`. */
export function readFormTarget(form: HTMLFormElement, submitter?: Element | null): string {
  return (readAttr(submitter, 'formtarget') ?? readAttr(form, 'target') ?? '').trim()
}

/**
 * Resolves a form's submission URL safely against `documentBaseURI` (respecting `<base href>`)
 * when `action` is non-empty, or `pageHref` when omitted/empty. Returns null if invalid.
 */
export function resolveSafeFormUrl(
  form: HTMLFormElement,
  pageHref: string,
  submitter?: Element | null,
  documentBaseURI?: string
): URL | null {
  const raw = readFormAction(form, submitter)
  const trimmed = raw?.trim() ?? ''
  const base = trimmed ? (documentBaseURI || pageHref) : pageHref
  try {
    return new URL(trimmed || pageHref, base)
  } catch {
    return null
  }
}

/**
 * Checks whether a page and (optional) enclosing form submit to an allowed scheme.
 * Respects `<base href>` so `<base href="http://evil.example/">` + `action="login"` is caught.
 */
export function isSafeFormAction(
  form: HTMLFormElement | null,
  pageHref: string,
  opts: { requireHttps: boolean; submitter?: Element | null; documentBaseURI?: string }
): boolean {
  let pageUrl: URL
  try {
    pageUrl = new URL(pageHref)
  } catch {
    return false
  }
  if (opts.requireHttps) {
    if (pageUrl.protocol !== 'https:') return false
  } else if (pageUrl.protocol !== 'https:' && pageUrl.protocol !== 'http:') {
    return false
  }
  if (!form) return true
  const actionUrl = resolveSafeFormUrl(form, pageHref, opts.submitter, opts.documentBaseURI)
  if (!actionUrl) return false
  if (opts.requireHttps || pageUrl.protocol === 'https:') {
    return actionUrl.protocol === 'https:'
  }
  return actionUrl.protocol === 'https:' || actionUrl.protocol === 'http:'
}

/**
 * Autofill overlays may only open in response to a recent trusted pointer event on that
 * specific field or a recent trusted Tab keyboard navigation into it (never from
 * programmatic `el.focus()` after an unrelated click elsewhere on the page).
 */
export function canTriggerAutofill(opts: {
  eventTrusted: boolean
  userActivationActive: boolean
  documentHasFocus: boolean
  fieldDirectlyInteracted: boolean
}): boolean {
  return Boolean(
    opts.eventTrusted &&
      opts.userActivationActive &&
      opts.documentHasFocus &&
      opts.fieldDirectlyInteracted
  )
}
