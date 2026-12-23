import { describe, expect, it } from 'vitest'
import { allowLocalRequest } from './local-files'

const ask = (resourceType: string, file: string, opener?: unknown) =>
  allowLocalRequest({ url: 'file:///Users/me/' + file, resourceType, webContents: { opener } })

describe('allowLocalRequest', () => {
  it('opens local pages with their styles, scripts and pictures', () => {
    for (const [type, file] of [['mainFrame', 'page.html'], ['mainFrame', 'report.pdf'], ['stylesheet', 'a.css?v=1'],
      ['script', 'a.js'], ['script', 'a.mjs'], ['image', 'a.png'], ['font', 'a.woff2'], ['media', 'a.mp4']]) {
      expect(ask(type, file), type).toBe(true)
    }
  })

  it('refuses every way of reading a file back', () => {
    for (const [type, file] of [['xhr', '.ssh/id_rsa'], ['subFrame', 'notes.txt'], ['object', 'notes.txt'],
      ['script', 'config.json'], ['script', 'notes.txt'], ['stylesheet', 'notes.txt'], ['other', 'a.js']]) {
      expect(ask(type, file), type).toBe(false)
    }
    expect(ask('mainFrame', 'notes.txt', {})).toBe(false)
  })
})
