import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'
import { COLORWAY_CHOICES, colorwayTint, colorwayUsesHue, sidebarTextContrast, windowColor } from './tint'

describe('profile colorway', () => {
  it('defaults to Graphite and keeps saved colorways', () => {
    expect(normalizeSettings({}).colorway).toBe('graphite')
    expect(normalizeSettings({ colorway: 'unknown' }).colorway).toBe('graphite')
    for (const colorway of ['graphite', 'mono', 'soft', 'vivid']) {
      expect(normalizeSettings({ colorway }).colorway).toBe(colorway)
    }
  })

  it('offers Mono with pure white/black window colors and no profile hue', () => {
    expect(COLORWAY_CHOICES.map((c) => c.id)).toEqual(['graphite', 'mono', 'soft', 'vivid'])
    expect(colorwayUsesHue('mono')).toBe(false)
    expect(colorwayUsesHue('graphite')).toBe(false)
    expect(colorwayUsesHue('soft')).toBe(true)
    expect(colorwayUsesHue('vivid')).toBe(true)
    expect(colorwayTint(210, 'mono', 1.4)).toEqual({ hue: 0, tint: 0 })
    expect(windowColor({ hue: 210, vivid: 1.4 }, 'mono', false)).toBe('#ffffff')
    expect(windowColor({ hue: 210, vivid: 1.4 }, 'mono', true)).toBe('#000000')
    expect(sidebarTextContrast(0, 0, false, 'mono')).toBe(21)
    expect(sidebarTextContrast(0, 0, true, 'mono')).toBe(21)
  })
})

describe('app icon', () => {
  it('defaults to default and keeps valid alternative icons', () => {
    expect(normalizeSettings({}).appIcon).toBe('default')
    expect(normalizeSettings({ appIcon: 'unknown' }).appIcon).toBe('default')
    for (const appIcon of ['default', 'chrome', 'liquid']) {
      expect(normalizeSettings({ appIcon }).appIcon).toBe(appIcon)
    }
  })
})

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

describe('floating video over other apps', () => {
  it('defaults to on and keeps an explicit choice', () => {
    expect(normalizeSettings({}).floatingVideoOverApps).toBe(true)
    expect(normalizeSettings({ floatingVideoOverApps: false }).floatingVideoOverApps).toBe(false)
  })
})

describe('privacy signals', () => {
  it('defaults to off and retains saved preferences', () => {
    expect(normalizeSettings({}).globalPrivacyControl).toBe(false)
    for (const value of [true, false]) {
      expect(normalizeSettings({ globalPrivacyControl: value }).globalPrivacyControl).toBe(value)
    }
  })
})
