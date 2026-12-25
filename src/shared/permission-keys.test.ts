import { describe, expect, it } from 'vitest'
import {
  OPAQUE_TOP_ORIGIN,
  formatPermissionKey,
  parsePermissionKey,
  permissionKeyInvolvesOrigin
} from './permission-keys'

describe('permission-keys', () => {
  it('parses plain, double-keyed, opaque-top, and profile-partitioned permission keys', () => {
    expect(parsePermissionKey('https://example.com')).toEqual({
      requestingOrigin: 'https://example.com'
    })
    expect(parsePermissionKey('https://parent.example -> https://meet.example')).toEqual({
      topOrigin: 'https://parent.example',
      requestingOrigin: 'https://meet.example'
    })
    expect(parsePermissionKey('persist:space-work|https://parent.example -> https://meet.example')).toEqual({
      partition: 'persist:space-work',
      topOrigin: 'https://parent.example',
      requestingOrigin: 'https://meet.example'
    })
    expect(parsePermissionKey(`${OPAQUE_TOP_ORIGIN} -> https://meet.example`)).toEqual({
      topOrigin: OPAQUE_TOP_ORIGIN,
      requestingOrigin: 'https://meet.example'
    })
  })

  it('matches every permission key involving a reset origin across profiles and embeds', () => {
    const origin = 'https://meet.example'
    expect(permissionKeyInvolvesOrigin('https://meet.example', origin)).toBe(true)
    expect(permissionKeyInvolvesOrigin('persist:space-work|https://meet.example', origin)).toBe(true)
    expect(permissionKeyInvolvesOrigin('https://docs.example -> https://meet.example', origin)).toBe(true)
    expect(permissionKeyInvolvesOrigin('https://meet.example -> https://embed.example', origin)).toBe(true)
    expect(permissionKeyInvolvesOrigin('persist:space-work|https://docs.example -> https://meet.example', origin)).toBe(true)
    expect(permissionKeyInvolvesOrigin('opaque -> https://meet.example', origin)).toBe(true)

    expect(permissionKeyInvolvesOrigin('https://other.example', origin)).toBe(false)
    expect(permissionKeyInvolvesOrigin('https://meet.example.evil.com', origin)).toBe(false)
  })

  it('formats partitioned and double-keyed permission keys into readable labels', () => {
    const spaces = [
      { id: 'work', name: 'Work' },
      { id: 'personal', name: 'Personal' }
    ]
    expect(formatPermissionKey('https://meet.example', spaces)).toEqual({
      label: 'meet.example',
      detail: '',
      hostForIcon: 'meet.example'
    })
    expect(formatPermissionKey('https://docs.example -> https://meet.example', spaces)).toEqual({
      label: 'meet.example, Inside docs.example',
      detail: 'Inside docs.example',
      hostForIcon: 'meet.example'
    })
    expect(formatPermissionKey('persist:space-work|https://docs.example -> https://meet.example', spaces)).toEqual({
      label: 'meet.example, Inside docs.example · Work profile',
      detail: 'Inside docs.example · Work profile',
      hostForIcon: 'meet.example'
    })
    expect(formatPermissionKey('persist:space-deleted|https://meet.example', spaces)).toEqual({
      label: 'meet.example, Separate profile',
      detail: 'Separate profile',
      hostForIcon: 'meet.example'
    })
    expect(formatPermissionKey('opaque -> https://meet.example', spaces)).toEqual({
      label: 'meet.example, Inside a local page',
      detail: 'Inside a local page',
      hostForIcon: 'meet.example'
    })
  })
})
