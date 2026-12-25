import { z } from 'zod'

const id = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_:-]+$/)
const name = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const stepsSchema = z.array(z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('createSpace'), name, alias: id }),
  z.strictObject({ op: z.literal('createFolder'), name, alias: id, spaceId: id.nullable() }),
  z.strictObject({ op: z.literal('rename'), id, name }),
  z.strictObject({ op: z.literal('movePath'), id, destinationId: id.nullable() }),
  z.strictObject({ op: z.literal('movePaths'), ids: z.array(id).min(1).max(100), destinationId: id.nullable() }),
  z.strictObject({ op: z.literal('moveFolder'), id, spaceId: id.nullable() }),
  z.strictObject({ op: z.literal('reorderSpace'), id, beforeId: id.nullable() }),
  z.strictObject({ op: z.literal('reorderFolder'), id, beforeId: id.nullable() }),
  z.strictObject({ op: z.literal('reorderPath'), id, beforeId: id.nullable() }),
  z.strictObject({ op: z.literal('deleteFolder'), id }),
  z.strictObject({ op: z.literal('merge'), id, intoId: id }),
  z.strictObject({ op: z.literal('archiveSpace'), id }),
  z.strictObject({ op: z.literal('closePath'), id }),
  z.strictObject({ op: z.literal('closePaths'), ids: z.array(id).min(1).max(100) }),
  z.strictObject({ op: z.literal('closeTab'), id })
])).min(1).max(50)
export type Steps = z.infer<typeof stepsSchema>
export const planIdSchema = z.uuid()
export const spaceIdFilterSchema = id
export const searchQuerySchema = z.string().trim().min(1).max(200).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const searchLimitSchema = z.number().int().min(1).max(100)

export const clientIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/)
export const clientNameSchema = z.string().trim().min(1).max(40).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const clientInfoSchema = z.strictObject({
  id: clientIdSchema,
  name: clientNameSchema.optional()
})
export type AgentClient = { id: string; name: string }

export function parseAgentClient(raw: unknown): AgentClient | null {
  if (raw === undefined) return { id: 'default', name: 'Local tool' }
  const result = clientInfoSchema.safeParse(raw)
  if (!result.success) return null
  return { id: result.data.id, name: result.data.name ?? 'Local tool' }
}

export const tabIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/)
/** `e4` on the page, or `f2e4` inside its second readable embedded frame. */
export const elementRefSchema = z.string().min(2).max(16).regex(/^(?:f[1-9]\d*)?e[1-9]\d*$/)
export const selectorSchema = z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const httpUrlSchema = z.string().min(1).max(4096).refine(raw => {
  if (/[\p{Cc}\p{Cf}]/u.test(raw) || raw !== raw.trim()) return false
  try {
    const url = new URL(raw)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch {
    return false
  }
}, 'Expected an http:// or https:// URL without embedded credentials')
export const httpOriginSchema = z.string().min(1).max(512).refine(raw => {
  if (/[\p{Cc}\p{Cf}]/u.test(raw) || raw !== raw.trim()) return false
  try {
    const url = new URL(raw)
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username && !url.password && url.origin === raw
  } catch {
    return false
  }
}, 'Expected a normalized http:// or https:// origin (e.g. https://accounts.google.com)')
export const cssPropertyNameSchema = z.string().trim().min(1).max(64).regex(/^(?:--)?[a-zA-Z][a-zA-Z0-9-]*$/)
export const attributeNameSchema = z.string().trim().min(1).max(64).regex(/^[a-zA-Z][a-zA-Z0-9_.:-]*$/)
export const queryLimitSchema = z.number().int().min(1).max(50)
export const scrollDirectionSchema = z.enum(['up', 'down', 'top', 'bottom'])
export const scrollAmountSchema = z.number().int().min(1).max(5000)
export const waitTimeoutSchema = z.number().int().min(100).max(15000)
export const fillValueSchema = z.string().max(10000)
export const waitTextSchema = z.string().min(1).max(500)
export const consoleLevelSchema = z.enum(['debug', 'info', 'warning', 'error'])
export const logLimitSchema = z.number().int().min(1).max(200)
export const networkStatusFilterSchema = z.enum(['all', 'error'])
export const resourceTypeFilterSchema = z.string().trim().min(1).max(32).regex(/^[a-zA-Z]+$/)
export const viewportPresetSchema = z.enum(['desktop', 'tablet', 'mobile'])
export const viewportWidthSchema = z.number().int().min(320).max(1920)
export const viewportHeightSchema = z.number().int().min(320).max(1440)
export const screenshotFormatSchema = z.enum(['png', 'jpeg'])
export const screenshotQualitySchema = z.number().int().min(30).max(95)
export const keyModifierSchema = z.enum(['shift', 'control', 'alt', 'meta'])
export const CLIPBOARD_SHORTCUT_ERROR = "Agents can't use copy, cut or paste shortcuts."

/** Blocks OS clipboard shortcuts so agents and pages cannot read or overwrite the user's clipboard. */
export function isClipboardShortcut(key: string, modifiers?: readonly string[]): boolean {
  if (!modifiers?.length) return false
  const lower = key.toLowerCase()
  const hasPrimary = modifiers.includes('control') || modifiers.includes('meta')
  const hasShift = modifiers.includes('shift')
  if (hasPrimary && (lower === 'v' || lower === 'c' || lower === 'x')) return true
  if (hasShift && lower === 'delete') return true
  if ((hasShift || hasPrimary) && lower === 'insert') return true
  return false
}
const NAMED_KEYS = new Set([
  'Enter', 'Return', 'Escape', 'Tab', 'Backspace', 'Delete', 'Space',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown'
])
export const pressKeySchema = z.string().min(1).max(16).refine(
  k => NAMED_KEYS.has(k) || (/^[\x20-\x7e]$/.test(k)),
  'Unsupported key name'
)

const targetCheck = (v: { ref?: string; selector?: string }) => (v.ref ? 1 : 0) + (v.selector ? 1 : 0) === 1

const agentRequestSchema = z.union([
  z.strictObject({
    command: z.literal('workspace.inspect'),
    spaceId: spaceIdFilterSchema.optional(),
    summaryOnly: z.boolean().optional()
  }),
  z.strictObject({
    command: z.literal('workspace.search'),
    query: searchQuerySchema,
    limit: searchLimitSchema.optional()
  }),
  z.strictObject({ command: z.literal('workspace.find_duplicates') }),
  z.strictObject({ command: z.literal('workspace.checkpoint') }),
  z.strictObject({ command: z.literal('workspace.checkpoints') }),
  z.strictObject({ command: z.literal('workspace.find_inactive'), days: z.number().int().min(1).max(36500) }),
  z.strictObject({ command: z.literal('workspace.preview'), steps: stepsSchema }),
  z.strictObject({ command: z.literal('workspace.apply'), planId: planIdSchema }),
  z.strictObject({ command: z.literal('browser.list') }),
  z.strictObject({
    command: z.literal('browser.open'),
    url: httpUrlSchema,
    authenticated: z.boolean().optional(),
    allowedOrigins: z.array(httpOriginSchema).max(4).optional()
  }).refine(
    v => !v.allowedOrigins?.length || v.authenticated === true,
    'allowedOrigins requires authenticated: true'
  ),
  z.strictObject({ command: z.literal('browser.navigate'), tabId: tabIdSchema, url: httpUrlSchema }),
  z.strictObject({ command: z.literal('browser.snapshot'), tabId: tabIdSchema }),
  z.strictObject({
    command: z.literal('browser.query'),
    tabId: tabIdSchema,
    selector: selectorSchema,
    styles: z.array(cssPropertyNameSchema).max(20).optional(),
    attributes: z.array(attributeNameSchema).max(20).optional(),
    includeText: z.boolean().optional(),
    limit: queryLimitSchema.optional()
  }),
  z.strictObject({ command: z.literal('browser.inspect_active') }),
  z.strictObject({
    command: z.literal('browser.screenshot'),
    tabId: tabIdSchema,
    format: screenshotFormatSchema.optional(),
    quality: screenshotQualitySchema.optional(),
    ref: elementRefSchema.optional(),
    selector: selectorSchema.optional(),
    annotate: z.boolean().optional()
  }).refine(v => !(v.ref && v.selector), 'Specify at most one of ref or selector'),
  z.strictObject({
    command: z.literal('browser.console'),
    tabId: tabIdSchema,
    level: consoleLevelSchema.optional(),
    limit: logLimitSchema.optional(),
    clear: z.boolean().optional()
  }),
  z.strictObject({
    command: z.literal('browser.network'),
    tabId: tabIdSchema,
    status: networkStatusFilterSchema.optional(),
    resourceType: resourceTypeFilterSchema.optional(),
    limit: logLimitSchema.optional(),
    clear: z.boolean().optional()
  }),
  z.strictObject({
    command: z.literal('browser.viewport'),
    tabId: tabIdSchema,
    preset: viewportPresetSchema.optional(),
    width: viewportWidthSchema.optional(),
    height: viewportHeightSchema.optional(),
    mobile: z.boolean().optional()
  }).refine(
    v => (v.preset !== undefined && v.width === undefined && v.height === undefined) ||
         (v.preset === undefined && v.width !== undefined && v.height !== undefined),
    'Specify either preset or both width and height'
  ),
  z.strictObject({
    command: z.literal('browser.click'),
    tabId: tabIdSchema,
    ref: elementRefSchema.optional(),
    selector: selectorSchema.optional()
  }).refine(targetCheck, 'Specify exactly one of ref or selector'),
  z.strictObject({
    command: z.literal('browser.hover'),
    tabId: tabIdSchema,
    ref: elementRefSchema.optional(),
    selector: selectorSchema.optional()
  }).refine(targetCheck, 'Specify exactly one of ref or selector'),
  z.strictObject({
    command: z.literal('browser.press_key'),
    tabId: tabIdSchema,
    key: pressKeySchema,
    modifiers: z.array(keyModifierSchema).max(4).optional()
  }).refine(v => !isClipboardShortcut(v.key, v.modifiers), CLIPBOARD_SHORTCUT_ERROR),
  z.strictObject({
    command: z.literal('browser.fill'),
    tabId: tabIdSchema,
    ref: elementRefSchema.optional(),
    selector: selectorSchema.optional(),
    value: fillValueSchema,
    submit: z.boolean().optional()
  }).refine(targetCheck, 'Specify exactly one of ref or selector'),
  z.strictObject({
    command: z.literal('browser.scroll'),
    tabId: tabIdSchema,
    direction: scrollDirectionSchema.optional(),
    amount: scrollAmountSchema.optional(),
    ref: elementRefSchema.optional()
  }).refine(v => Boolean(v.ref) !== Boolean(v.direction), 'Specify either direction or ref'),
  z.strictObject({
    command: z.literal('browser.wait'),
    tabId: tabIdSchema,
    selector: selectorSchema.optional(),
    text: waitTextSchema.optional(),
    timeoutMs: waitTimeoutSchema.optional()
  }).refine(v => !(v.selector && v.text), 'Specify at most one of selector or text'),
  z.strictObject({ command: z.literal('browser.back'), tabId: tabIdSchema }),
  z.strictObject({ command: z.literal('browser.close'), tabId: tabIdSchema })
])

export type AgentRequest = z.infer<typeof agentRequestSchema>
export type BrowserRequest = Extract<AgentRequest, { command: `browser.${string}` }>
export type WorkspaceRequest = Exclude<AgentRequest, BrowserRequest>

export function isBrowserRequest(req: AgentRequest): req is BrowserRequest {
  return req.command.startsWith('browser.')
}

export function isReadOnlyWorkspaceRequest(req: WorkspaceRequest): boolean {
  return req.command === 'workspace.inspect' ||
    req.command === 'workspace.search' ||
    req.command === 'workspace.find_duplicates' ||
    req.command === 'workspace.find_inactive' ||
    req.command === 'workspace.checkpoints' ||
    req.command === 'workspace.preview'
}

export function parseAgentRequest(raw: unknown): AgentRequest | null {
  const result = agentRequestSchema.safeParse(raw)
  return result.success ? result.data : null
}

export const parseWorkspaceRequest = parseAgentRequest
