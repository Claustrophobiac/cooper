import { describe, expect, it } from 'vitest'
import {
  AUTOFILL_OVERLAY_PAD,
  buildAutofillMenu,
  computeAutofillBounds,
  parseAutofillOpenRequest,
  type AutofillOpenRequest
} from './autofill-overlay'

const baseReq: AutofillOpenRequest = {
  token: 1,
  rect: { left: 100, top: 200, width: 260, height: 36 },
  allowLogin: true,
  isPw: true,
  isNewPw: false,
  isUser: false,
  hasPairedPw: false,
  contactKind: null
}

describe('parseAutofillOpenRequest', () => {
  it('accepts a valid request and rejects malformed payloads', () => {
    expect(parseAutofillOpenRequest(baseReq)).toEqual(baseReq)
    expect(parseAutofillOpenRequest(null)).toBeNull()
    expect(parseAutofillOpenRequest({ ...baseReq, token: 0 })).toBeNull()
    expect(parseAutofillOpenRequest({ ...baseReq, token: 1.5 })).toBeNull()
    expect(parseAutofillOpenRequest({ ...baseReq, rect: { left: 0, top: 0, width: 0, height: 20 } })).toBeNull()
    expect(parseAutofillOpenRequest({ ...baseReq, rect: { left: NaN, top: 0, width: 100, height: 20 } })).toBeNull()
    expect(parseAutofillOpenRequest({ ...baseReq, contactKind: '__proto__' })).toBeNull()
  })
})

describe('buildAutofillMenu', () => {
  it('builds unlock, saved account, generator, and contact items in main process', () => {
    const locked = buildAutofillMenu(
      baseReq,
      { locked: true, accounts: [], contact: null, allowGenerate: false },
      'example.com'
    )
    expect(locked.items).toHaveLength(1)
    expect(locked.items[0]).toMatchObject({ kind: 'unlock', title: 'Unlock Cooper Passwords', subtitle: 'example.com' })
    expect(locked.actions.get(locked.items[0].id)).toEqual({ kind: 'unlock' })

    const unlocked = buildAutofillMenu(
      baseReq,
      {
        locked: false,
        accounts: [{ id: 'acc-1', username: 'alice@example.com', host: 'example.com' }],
        contact: null,
        allowGenerate: true
      },
      'example.com'
    )
    expect(unlocked.items).toHaveLength(1)
    expect(unlocked.items[0]).toMatchObject({ kind: 'account', title: 'alice@example.com' })
    expect(unlocked.actions.get(unlocked.items[0].id)).toEqual({ kind: 'account', accountId: 'acc-1' })

    const newPw = buildAutofillMenu(
      { ...baseReq, isNewPw: true },
      { locked: false, accounts: [{ id: 'acc-1', username: 'a', host: 'example.com' }], contact: null, allowGenerate: true },
      'example.com'
    )
    expect(newPw.items).toHaveLength(1)
    expect(newPw.items[0]).toMatchObject({ kind: 'generate', title: 'Use strong password' })

    const contact = buildAutofillMenu(
      { ...baseReq, allowLogin: false, isPw: false, contactKind: 'email' },
      {
        locked: false,
        accounts: [{ id: 'acc-1', username: 'a', host: 'example.com' }],
        contact: {
          fullName: 'Ada Lovelace',
          email: 'ada@example.com',
          phone: '555-0100',
          street: '',
          city: '',
          postalCode: '',
          country: ''
        },
        allowGenerate: true
      },
      'example.com'
    )
    expect(contact.items).toHaveLength(1)
    expect(contact.items[0]).toMatchObject({ kind: 'contact', title: 'Fill ada@example.com' })
    expect(contact.actions.get(contact.items[0].id)?.kind).toBe('contact')
  })
})

describe('computeAutofillBounds', () => {
  it('positions below input with zoom scaling and shadow padding, flipping above near bottom', () => {
    const below = computeAutofillBounds({
      anchor: { left: 100, top: 200, width: 250, height: 30 },
      viewBounds: { x: 240, y: 10, width: 1000, height: 800 },
      winBounds: { width: 1240, height: 820 },
      zoomFactor: 1.5,
      itemCount: 2
    })
    expect(below.x).toBe(240 + 150 - AUTOFILL_OVERLAY_PAD)
    expect(below.y).toBe(10 + 300 + 45 + 4 - AUTOFILL_OVERLAY_PAD)
    expect(below.width).toBe(320 + AUTOFILL_OVERLAY_PAD * 2)

    const above = computeAutofillBounds({
      anchor: { left: 50, top: 760, width: 240, height: 32 },
      viewBounds: { x: 200, y: 0, width: 1000, height: 800 },
      winBounds: { width: 1200, height: 800 },
      zoomFactor: 1,
      itemCount: 3
    })
    // Placed above anchor (760 - height - 4 - pad)
    expect(above.y + above.height - AUTOFILL_OVERLAY_PAD).toBeLessThanOrEqual(760)
  })
})
