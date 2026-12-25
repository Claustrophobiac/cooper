import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { allowLocalRequest } from './local-files'

const PAGE = 'file:///Users/me/docs/page.html'
const ask = (resourceType: string, file: string, opener?: unknown, pageUrl: string | undefined = PAGE) =>
  allowLocalRequest(
    { url: file.startsWith('file:') ? file : 'file:///Users/me/docs/' + file, resourceType, webContents: { opener } },
    pageUrl
  )

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('allowLocalRequest', () => {
  it('opens local pages with their same-directory and subdirectory styles, scripts and pictures', () => {
    for (const [type, file] of [
      ['mainFrame', 'page.html'],
      ['mainFrame', 'report.pdf'],
      ['stylesheet', 'a.css?v=1'],
      ['stylesheet', 'assets/a.css'],
      ['script', 'a.js'],
      ['script', 'sub/a.mjs'],
      ['image', 'a.png'],
      ['font', 'fonts/a.woff2'],
      ['media', 'a.mp4']
    ]) {
      expect(ask(type, file), type).toBe(true)
    }
  })

  it('refuses every way of reading a file back', () => {
    for (const [type, file] of [
      ['xhr', '.ssh/id_rsa'],
      ['subFrame', 'notes.txt'],
      ['object', 'notes.txt'],
      ['script', 'config.json'],
      ['script', 'notes.txt'],
      ['stylesheet', 'notes.txt'],
      ['other', 'a.js']
    ]) {
      expect(ask(type, file), type).toBe(false)
    }
    expect(ask('mainFrame', 'notes.txt', {})).toBe(false)
  })

  it('blocks cross-directory subresources and non-file page origins', () => {
    expect(ask('image', 'file:///Users/me/Desktop/private.png')).toBe(false)
    expect(ask('script', 'file:///Users/me/docs/../secrets.js')).toBe(false)
    expect(ask('stylesheet', 'file:///Users/me/docs-other/a.css')).toBe(false)
    expect(ask('image', 'a.png', undefined, 'https://evil.example/')).toBe(false)
    expect(ask('image', 'a.png', undefined, '')).toBe(false)
  })

  it('blocks symlinks inside the page directory that point outside it', () => {
    const root = mkdtempSync(join(tmpdir(), 'cooper-local-files-'))
    tempDirs.push(root)
    const pageDir = join(root, 'saved')
    const secretDir = join(root, 'secret')
    mkdirSync(pageDir)
    mkdirSync(secretDir)
    const pageFile = join(pageDir, 'index.html')
    const okImg = join(pageDir, 'ok.png')
    const secretImg = join(secretDir, 'private.png')
    const escapeLink = join(pageDir, 'leak.png')
    writeFileSync(pageFile, '<html></html>')
    writeFileSync(okImg, 'ok')
    writeFileSync(secretImg, 'secret')
    symlinkSync(secretImg, escapeLink)

    const pageUrl = pathToFileURL(pageFile).href
    expect(allowLocalRequest({ url: pathToFileURL(okImg).href, resourceType: 'image' }, pageUrl)).toBe(true)
    expect(allowLocalRequest({ url: pathToFileURL(escapeLink).href, resourceType: 'image' }, pageUrl)).toBe(false)
  })
})
