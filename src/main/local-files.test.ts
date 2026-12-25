import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { allowLocalRequest, extractLocalHtmlTargets } from './local-files'

// Windows only accepts file URLs with a drive letter.
const HOME = process.platform === 'win32' ? 'file:///C:/Users/me/' : 'file:///Users/me/'
const PAGE = HOME + 'docs/page.html'
const ask = (resourceType: string, file: string, opener?: unknown, pageUrl: string | undefined = PAGE) =>
  allowLocalRequest(
    { url: file.startsWith('file:') ? file : HOME + 'docs/' + file, resourceType, webContents: { opener } },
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

  it('never reaches for a file on another computer', () => {
    expect(ask('mainFrame', 'file://attacker.example/share/a.html')).toBe(false)
    expect(ask('image', 'file://attacker.example/share/a.png', undefined, 'file://attacker.example/share/a.html')).toBe(false)
    expect(ask('mainFrame', HOME.replace('file:///', 'file://localhost/') + 'docs/page.html')).toBe(true)
  })

  it('blocks cross-directory subresources and non-file page origins', () => {
    expect(ask('image', HOME + 'Desktop/private.png')).toBe(false)
    expect(ask('script', HOME + 'docs/../secrets.js')).toBe(false)
    expect(ask('stylesheet', HOME + 'docs-other/a.css')).toBe(false)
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
    writeFileSync(pageFile, '<html></html>')
    writeFileSync(okImg, 'ok')
    writeFileSync(secretImg, 'secret')
    // Windows lets any account make a junction, but not a file symlink. Other systems ignore the type.
    symlinkSync(secretDir, join(pageDir, 'linked'), 'junction')
    const escapes = [join(pageDir, 'linked', 'private.png')]
    if (process.platform !== 'win32') {
      symlinkSync(secretImg, join(pageDir, 'leak.png'))
      escapes.push(join(pageDir, 'leak.png'))
    }

    const pageUrl = pathToFileURL(pageFile).href
    expect(allowLocalRequest({ url: pathToFileURL(okImg).href, resourceType: 'image' }, pageUrl)).toBe(true)
    for (const escape of escapes) {
      expect(allowLocalRequest({ url: pathToFileURL(escape).href, resourceType: 'image' }, pageUrl), escape).toBe(false)
    }
  })
})

describe('extractLocalHtmlTargets', () => {
  it('skips UNC and double-slash network paths before calling existsSync', () => {
    const probed: string[] = []
    const result = extractLocalHtmlTargets(
      [
        'cooper',
        '\\\\evil.example\\share\\a.html',
        '//evil.example/share/a.html',
        '\\/evil.example/share/a.html',
        '/\\evil.example\\share\\a.html',
        '  \\\\evil.example\\share\\b.htm  ',
        '--flag=page.html',
        'https://example.com/a.html',
        '/tmp/notes.txt'
      ],
      p => {
        probed.push(p)
        return true
      }
    )
    expect(result).toEqual([])
    expect(probed).toEqual([])
  })

  it('returns file:// URLs for existing local HTML arguments', () => {
    const root = mkdtempSync(join(tmpdir(), 'cooper-local-argv-'))
    tempDirs.push(root)
    const htmlFile = join(root, 'page.html')
    const missingFile = join(root, 'missing.htm')
    writeFileSync(htmlFile, '<html></html>')
    expect(extractLocalHtmlTargets(['cooper', htmlFile, missingFile])).toEqual([
      pathToFileURL(htmlFile).toString()
    ])
  })
})
