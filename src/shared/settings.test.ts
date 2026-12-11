import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'

describe('Picture-in-Picture settings', () => {
  it('starts off even for profiles with the old automatic pop-out default', () => {
    expect(normalizeSettings({}).pictureInPicture).toBe(false)
    expect(normalizeSettings({ floatingVideo: true }).pictureInPicture).toBe(false)
  })

  it('keeps manual playback available when automatic pop-out is off', () => {
    const prefs = { pictureInPicture: true, floatingVideo: false }
    expect(normalizeSettings(prefs)).toMatchObject(prefs)
  })
})
