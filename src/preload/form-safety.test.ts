import { describe, expect, it } from 'vitest'
import {
  canTriggerAutofill,
  isSafeFormAction,
  readFormAction,
  readFormMethod,
  readFormTarget,
  resolveSafeFormUrl
} from './form-safety'

/** Minimal DOM-like fake Element/Form that mimics HTMLFormElement DOM clobbering. */
function fakeElement(attrs: Record<string, string | null>, clobberedProps: Record<string, unknown> = {}) {
  const el = Object.create(Element.prototype) as HTMLFormElement & Record<string, unknown>
  Object.defineProperty(el, '_attrs', { value: attrs, enumerable: false })
  for (const [k, v] of Object.entries(clobberedProps)) el[k] = v
  return el
}

// Provide a minimal Element.prototype.getAttribute in Node test environment if absent.
if (typeof globalThis.Element === 'undefined') {
  class FakeElement {
    getAttribute(this: { _attrs?: Record<string, string | null> }, name: string): string | null {
      return this._attrs && name in this._attrs ? this._attrs[name] : null
    }
  }
  ;(globalThis as unknown as { Element: typeof FakeElement }).Element = FakeElement
}

describe('form-safety DOM clobbering & <base href> resistance', () => {
  it('reads action/method/target via native getAttribute even when clobbered by named inputs', () => {
    const clobberInput = { tagName: 'INPUT', toString: () => '[object HTMLInputElement]' }
    const form = fakeElement(
      { action: 'http://attacker.example/steal', method: 'POST', target: '_blank' },
      { action: clobberInput, method: clobberInput, target: clobberInput }
    )
    expect(readFormAction(form)).toBe('http://attacker.example/steal')
    expect(readFormMethod(form)).toBe('post')
    expect(readFormTarget(form)).toBe('_blank')
    expect(resolveSafeFormUrl(form, 'https://bank.example/login')?.href).toBe('http://attacker.example/steal')
  })

  it('blocks password autofill/capture when a form with clobbered action submits over HTTP', () => {
    const clobberInput = { toString: () => 'https://bank.example/safe' }
    const form = fakeElement(
      { action: 'http://evil.example/steal' },
      { action: clobberInput }
    )
    expect(isSafeFormAction(form, 'https://bank.example/login', { requireHttps: true })).toBe(false)
    expect(isSafeFormAction(form, 'https://bank.example/login', { requireHttps: false })).toBe(false)
  })

  it('respects <base href> when resolving relative form actions so HTTP base downgrades are blocked', () => {
    const form = fakeElement({ action: 'login' })
    const resolved = resolveSafeFormUrl(form, 'https://bank.example/app', null, 'http://evil.example/steal/')
    expect(resolved?.href).toBe('http://evil.example/steal/login')
    expect(
      isSafeFormAction(form, 'https://bank.example/app', {
        requireHttps: true,
        documentBaseURI: 'http://evil.example/steal/'
      })
    ).toBe(false)
    expect(
      isSafeFormAction(form, 'https://bank.example/app', {
        requireHttps: false,
        documentBaseURI: 'http://evil.example/steal/'
      })
    ).toBe(false)
    expect(
      isSafeFormAction(form, 'https://bank.example/app', {
        requireHttps: true,
        documentBaseURI: 'https://bank.example/v2/'
      })
    ).toBe(true)
  })

  it('checks submitter formaction overrides', () => {
    const form = fakeElement({ action: 'https://bank.example/login' })
    const badSubmitter = fakeElement({ formaction: 'http://evil.example/steal' })
    const jsSubmitter = fakeElement({ formaction: 'javascript:alert(1)' })
    const goodSubmitter = fakeElement({ formaction: 'https://bank.example/auth' })

    expect(isSafeFormAction(form, 'https://bank.example/', { requireHttps: true, submitter: badSubmitter })).toBe(false)
    expect(isSafeFormAction(form, 'https://bank.example/', { requireHttps: true, submitter: jsSubmitter })).toBe(false)
    expect(isSafeFormAction(form, 'https://bank.example/', { requireHttps: true, submitter: goodSubmitter })).toBe(true)
  })

  it('rejects non-HTTPS pages for passwords and non-web schemes for contacts', () => {
    const form = fakeElement({ action: '/submit' })
    expect(isSafeFormAction(form, 'http://example.com/login', { requireHttps: true })).toBe(false)
    expect(isSafeFormAction(form, 'http://example.com/contact', { requireHttps: false })).toBe(true)
    expect(isSafeFormAction(form, 'file:///Users/me/form.html', { requireHttps: false })).toBe(false)
    expect(isSafeFormAction(fakeElement({ action: 'javascript:void(0)' }), 'https://example.com/', { requireHttps: true })).toBe(false)
    expect(isSafeFormAction(fakeElement({ action: 'data:text/html,hi' }), 'http://example.com/', { requireHttps: false })).toBe(false)
    expect(isSafeFormAction(null, 'https://example.com/', { requireHttps: true })).toBe(true)
  })

  it('requires direct field interaction + trusted activation + focus to open autofill', () => {
    expect(
      canTriggerAutofill({
        eventTrusted: true,
        userActivationActive: true,
        documentHasFocus: true,
        fieldDirectlyInteracted: true
      })
    ).toBe(true)
    // Script el.focus() after an unrelated click has fieldDirectlyInteracted = false
    expect(
      canTriggerAutofill({
        eventTrusted: true,
        userActivationActive: true,
        documentHasFocus: true,
        fieldDirectlyInteracted: false
      })
    ).toBe(false)
    expect(
      canTriggerAutofill({
        eventTrusted: false,
        userActivationActive: true,
        documentHasFocus: true,
        fieldDirectlyInteracted: true
      })
    ).toBe(false)
    expect(
      canTriggerAutofill({
        eventTrusted: true,
        userActivationActive: false,
        documentHasFocus: true,
        fieldDirectlyInteracted: true
      })
    ).toBe(false)
    expect(
      canTriggerAutofill({
        eventTrusted: true,
        userActivationActive: true,
        documentHasFocus: false,
        fieldDirectlyInteracted: true
      })
    ).toBe(false)
  })
})
