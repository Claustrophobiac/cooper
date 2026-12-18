import { z } from 'zod'

const id = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_:-]+$/)
const name = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const stepsSchema = z.array(z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('createSpace'), name, alias: id }),
  z.strictObject({ op: z.literal('createFolder'), name, alias: id, spaceId: id.nullable() }),
  z.strictObject({ op: z.literal('rename'), id, name }),
  z.strictObject({ op: z.literal('movePath'), id, destinationId: id.nullable() }),
  z.strictObject({ op: z.literal('moveFolder'), id, spaceId: id.nullable() }),
  z.strictObject({ op: z.literal('reorderSpace'), id, beforeId: id.nullable() }),
  z.strictObject({ op: z.literal('merge'), id, intoId: id }),
  z.strictObject({ op: z.literal('archiveSpace'), id })
])).min(1).max(50)
export type Steps = z.infer<typeof stepsSchema>
export const planIdSchema = z.uuid()

export type WorkspaceRequest =
  | { command: 'workspace.preview'; steps: Steps }
  | { command: 'workspace.apply'; planId: string }
  | { command: 'workspace.inspect' | 'workspace.find_duplicates' | 'workspace.checkpoint' | 'workspace.checkpoints' }
  | { command: 'workspace.find_inactive'; days: number }

export function parseWorkspaceRequest(raw: Record<string, unknown>): WorkspaceRequest | null {
  const { command, days } = raw
  if (command === 'workspace.preview' && Object.keys(raw).length === 2) {
    const result = stepsSchema.safeParse(raw.steps)
    return result.success ? { command, steps: result.data } : null
  }
  if (command === 'workspace.apply' && Object.keys(raw).length === 2) {
    const result = planIdSchema.safeParse(raw.planId)
    return result.success ? { command, planId: result.data } : null
  }
  if (command === 'workspace.find_inactive') {
    return Object.keys(raw).length === 2 && typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 36500
      ? { command, days } : null
  }
  if (Object.keys(raw).length !== 1) return null
  switch (command) {
    case 'workspace.inspect':
    case 'workspace.find_duplicates':
    case 'workspace.checkpoint':
    case 'workspace.checkpoints':
      return { command }
    default: return null
  }
}
