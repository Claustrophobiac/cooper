import type { ContactProfile } from '../shared/settings'
import type { AutofillMenuItem } from '../shared/types'
import type { AutofillQueryResult } from './passwords'

export type ContactFieldKind = keyof ContactProfile

export interface AutofillOpenRequest {
  token: number
  rect: { left: number; top: number; width: number; height: number }
  allowLogin: boolean
  isPw: boolean
  isNewPw: boolean
  isUser: boolean
  hasPairedPw: boolean
  contactKind: ContactFieldKind | null
}

export type AutofillAction =
  | { kind: 'unlock' }
  | { kind: 'account'; accountId: string }
  | { kind: 'generate' }
  | { kind: 'contact'; contact: ContactProfile; fieldKind: ContactFieldKind }

export interface BuiltAutofillMenu {
  items: AutofillMenuItem[]
  actions: Map<number, AutofillAction>
}

export const AUTOFILL_OVERLAY_PAD = 18
const ITEM_HEIGHT = 44
const BOX_PADDING = 8
/** Five and a half rows, so a cut-off row shows there is more to scroll. */
const MAX_BOX_HEIGHT = 246

const CONTACT_KINDS = new Set<ContactFieldKind>([
  'fullName',
  'email',
  'phone',
  'street',
  'city',
  'postalCode',
  'country'
])

export function parseAutofillOpenRequest(raw: unknown): AutofillOpenRequest | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.token !== 'number' || !Number.isInteger(r.token) || r.token <= 0) return null
  const rect = r.rect as Record<string, unknown> | null | undefined
  if (!rect || typeof rect !== 'object') return null
  const left = Number(rect.left)
  const top = Number(rect.top)
  const width = Number(rect.width)
  const height = Number(rect.height)
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  const contactKind =
    r.contactKind === null || r.contactKind === undefined
      ? null
      : typeof r.contactKind === 'string' && CONTACT_KINDS.has(r.contactKind as ContactFieldKind)
        ? (r.contactKind as ContactFieldKind)
        : undefined
  if (contactKind === undefined) return null
  return {
    token: r.token,
    rect: { left, top, width, height },
    allowLogin: Boolean(r.allowLogin),
    isPw: Boolean(r.isPw),
    isNewPw: Boolean(r.isNewPw),
    isUser: Boolean(r.isUser),
    hasPairedPw: Boolean(r.hasPairedPw),
    contactKind
  }
}

/** Builds trusted main-process autofill menu items and their bound actions. */
export function buildAutofillMenu(
  req: AutofillOpenRequest,
  data: AutofillQueryResult,
  pageHost: string
): BuiltAutofillMenu {
  const items: AutofillMenuItem[] = []
  const actions = new Map<number, AutofillAction>()
  let nextId = 0

  const add = (item: Omit<AutofillMenuItem, 'id'>, action: AutofillAction) => {
    const id = nextId++
    items.push({ id, ...item })
    actions.set(id, action)
  }

  const hasLoginContext =
    req.allowLogin && (req.isPw || (req.isUser && (data.accounts.length > 0 || req.hasPairedPw)))

  if (hasLoginContext) {
    if (data.locked && !req.isNewPw) {
      add(
        { kind: 'unlock', title: 'Unlock Cooper Passwords', subtitle: pageHost || undefined },
        { kind: 'unlock' }
      )
    }
    if (!req.isNewPw) {
      for (const acc of data.accounts) {
        add(
          { kind: 'account', title: acc.username || acc.host, subtitle: acc.username ? acc.host : 'No username' },
          { kind: 'account', accountId: acc.id }
        )
      }
    }
    if (req.isNewPw && data.allowGenerate) {
      add(
        {
          kind: 'generate',
          title: 'Use strong password',
          subtitle: '20 random characters'
        },
        { kind: 'generate' }
      )
    }
  }

  if (req.contactKind && data.contact && data.contact[req.contactKind]) {
    const c = data.contact
    add(
      {
        kind: 'contact',
        title: c[req.contactKind],
        subtitle: 'From your contact details'
      },
      { kind: 'contact', contact: { ...c }, fieldKind: req.contactKind }
    )
  }

  return { items, actions }
}

/**
 * Computes window-relative bounds for the transparent autofill WebContentsView,
 * including `AUTOFILL_OVERLAY_PAD` around the card for drop shadows.
 */
export function computeAutofillBounds(opts: {
  anchor: { left: number; top: number; width: number; height: number }
  viewBounds: { x: number; y: number; width: number; height: number }
  winBounds: { width: number; height: number }
  zoomFactor: number
  itemCount: number
}): { x: number; y: number; width: number; height: number } {
  const zoom = Number.isFinite(opts.zoomFactor) && opts.zoomFactor > 0 ? opts.zoomFactor : 1
  const pad = AUTOFILL_OVERLAY_PAD
  const anchorLeft = opts.viewBounds.x + opts.anchor.left * zoom
  const anchorTop = opts.viewBounds.y + opts.anchor.top * zoom
  const anchorWidth = opts.anchor.width * zoom
  const anchorBottom = anchorTop + opts.anchor.height * zoom

  const maxBoxWidth = Math.max(180, opts.winBounds.width - 16)
  const boxWidth = Math.round(Math.min(maxBoxWidth, Math.max(220, Math.min(320, anchorWidth))))
  const boxHeight = Math.min(MAX_BOX_HEIGHT, Math.max(1, opts.itemCount) * ITEM_HEIGHT + BOX_PADDING)

  const boxLeft = Math.round(Math.max(8, Math.min(opts.winBounds.width - boxWidth - 8, anchorLeft)))
  const fitsBelow = anchorBottom + 4 + boxHeight <= opts.winBounds.height - 8
  const rawTop = fitsBelow ? anchorBottom + 4 : anchorTop - boxHeight - 4
  const boxTop = Math.round(Math.max(8, Math.min(opts.winBounds.height - boxHeight - 8, rawTop)))

  return {
    x: boxLeft - pad,
    y: boxTop - pad,
    width: boxWidth + pad * 2,
    height: boxHeight + pad * 2
  }
}
