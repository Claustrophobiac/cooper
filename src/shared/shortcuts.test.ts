import { describe, expect, it } from 'vitest'
import {
  acceleratorKeys,
  defaultAcceleratorFor,
  eventToAccelerator,
  formatAccelerator,
  formatHeldModifiers,
  normalizeAccelerator,
  normalizeShortcuts,
  resolveShortcut,
  shortcutHint,
  toElectronAccelerator
} from './shortcuts'

describe('shortcuts helpers', () => {
  it('keeps individual keycaps intact for default, custom and unbound shortcuts', () => {
    expect(acceleratorKeys('Ctrl+Shift+Tab', 'darwin')).toEqual(['⌃', '⇧', '⇥'])
    expect(acceleratorKeys('Shift+CmdOrCtrl+Tab', 'win32')).toEqual(['Ctrl', 'Shift', 'Tab'])
    expect(acceleratorKeys('CmdOrCtrl+Plus', 'linux')).toEqual(['Ctrl', '+'])
    expect(acceleratorKeys('Alt+F12', 'darwin')).toEqual(['⌥', 'F12'])
    expect(acceleratorKeys('')).toEqual([])
  })

  it.each(['darwin', 'win32', 'linux'])('cycles with Control and Tab on %s', (platform) => {
    const tab = { key: 'Tab', code: 'Tab', ctrlKey: true, metaKey: false, altKey: false }
    for (const shiftKey of [false, true]) {
      const id = shiftKey ? 'previousTab' : 'nextTab'
      expect(resolveShortcut(id, {}, platform)).toBe(eventToAccelerator({ ...tab, shiftKey }, platform))
    }
    expect(resolveShortcut('nextTab', { nextTab: '' }, platform)).toBe('')
  })

  it('canonicalizes accelerators and rejects bare non-function keys', () => {
    expect(normalizeAccelerator('cmd+shift+n')).toBe('Shift+CmdOrCtrl+N')
    expect(normalizeAccelerator('Option+Command+Ctrl+Shift+i')).toBe('Ctrl+Alt+Shift+CmdOrCtrl+I')
    expect(normalizeAccelerator('CmdOrCtrl++')).toBe('CmdOrCtrl+Plus')
    expect(normalizeAccelerator('f5')).toBe('F5')
    expect(normalizeAccelerator('')).toBe('')
    expect(normalizeAccelerator('a')).toBeNull()
    expect(normalizeAccelerator('Shift+A')).toBeNull()
    expect(normalizeAccelerator('CmdOrCtrl')).toBeNull()
  })

  it('formats accelerators with macOS symbols', () => {
    expect(formatAccelerator('Alt+Shift+CmdOrCtrl+N', 'darwin')).toBe('⌥⇧⌘N')
    expect(formatAccelerator('CmdOrCtrl+Plus', 'darwin')).toBe('⌘+')
    expect(formatAccelerator('CmdOrCtrl+[', 'darwin')).toBe('⌘[')
    expect(formatAccelerator('Ctrl+CmdOrCtrl+N', 'darwin')).toBe('⌃⌘N')
    expect(formatAccelerator('', 'darwin')).toBe('Not set')
  })

  it('maps KeyboardEvents using e.code so Option+key works on macOS', () => {
    // On macOS, Option+W gives key='∑' while code='KeyW'.
    expect(
      eventToAccelerator(
        { key: '∑', code: 'KeyW', metaKey: true, ctrlKey: false, altKey: true, shiftKey: false },
        'darwin'
      )
    ).toBe('Alt+CmdOrCtrl+W')

    // Shift + '=' with Cmd normalizes to CmdOrCtrl+Plus
    expect(
      eventToAccelerator(
        { key: '+', code: 'Equal', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        'darwin'
      )
    ).toBe('CmdOrCtrl+Plus')

    // Function key without modifiers is allowed
    expect(
      eventToAccelerator(
        { key: 'F5', code: 'F5', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBe('F5')

    // Bare letters and modifier-only keys return null
    expect(
      eventToAccelerator(
        { key: 't', code: 'KeyT', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBeNull()
    expect(
      eventToAccelerator(
        { key: 'Meta', code: 'MetaLeft', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBeNull()
  })

  it('resolves defaults, custom overrides, explicit unbinding, and sanitizes stored maps', () => {
    expect(resolveShortcut('newTrail')).toBe('CmdOrCtrl+T')
    expect(resolveShortcut('newTrail', { newTrail: 'Alt+CmdOrCtrl+T' })).toBe('Alt+CmdOrCtrl+T')
    expect(resolveShortcut('newTrail', { newTrail: '' })).toBe('')
    expect(shortcutHint('newTrail', { newTrail: '' }, 'darwin')).toBe('')
    expect(shortcutHint('newTrail', { newTrail: 'Alt+CmdOrCtrl+T' }, 'darwin')).toBe('⌥⌘T')

    const clean = normalizeShortcuts({
      newTrail: 'CmdOrCtrl+T', // redundant default -> dropped
      toggleSidebar: 'cmd+b', // canonicalized
      closeBranch: '', // explicitly unbound -> kept
      reload: 'r', // invalid bare key -> dropped
      unknownId: 'CmdOrCtrl+Z' // unknown -> dropped
    })
    expect(clean).toEqual({
      toggleSidebar: 'CmdOrCtrl+B',
      closeBranch: ''
    })
  })

  it('formats and records shortcuts appropriately on Windows', () => {
    expect(formatAccelerator('CmdOrCtrl+T', 'win32')).toBe('Ctrl+T')
    expect(formatAccelerator('Alt+Shift+CmdOrCtrl+N', 'win32')).toBe('Ctrl+Alt+Shift+N')
    expect(formatAccelerator('CmdOrCtrl+Plus', 'win32')).toBe('Ctrl++')
    expect(formatAccelerator('Ctrl+CmdOrCtrl+N', 'win32')).toBe('Ctrl+N')
    expect(formatAccelerator('CmdOrCtrl+Return', 'win32')).toBe('Ctrl+Enter')

    // newProfile avoids invalid Ctrl+Ctrl+N on Windows
    expect(defaultAcceleratorFor('newProfile', 'darwin')).toBe('Ctrl+CmdOrCtrl+N')
    expect(defaultAcceleratorFor('newProfile', 'win32')).toBe('Alt+CmdOrCtrl+N')
    expect(resolveShortcut('newProfile', undefined, 'win32')).toBe('Alt+CmdOrCtrl+N')
    expect(shortcutHint('newProfile', undefined, 'win32')).toBe('Ctrl+Alt+N')
    expect(toElectronAccelerator('Ctrl+CmdOrCtrl+N', 'win32')).toBe('CmdOrCtrl+N')

    // Recording Ctrl+T on Windows produces CmdOrCtrl+T (not Ctrl+T)
    expect(
      eventToAccelerator({ key: 't', code: 'KeyT', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, 'win32')
    ).toBe('CmdOrCtrl+T')
    expect(
      eventToAccelerator({ key: '+', code: 'Equal', metaKey: false, ctrlKey: true, altKey: false, shiftKey: true }, 'win32')
    ).toBe('CmdOrCtrl+Plus')
    expect(
      formatHeldModifiers({ metaKey: false, ctrlKey: true, altKey: true, shiftKey: false }, 'win32')
    ).toBe('Ctrl+Alt')
  })
})
