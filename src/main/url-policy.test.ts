import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  isAllowedPageNavigation,
  isAllowedUiFileRequest,
  isAllowedWindowOpenUrl,
  isExternalAppScheme,
  isHttpUrl,
  isWebBlobUrl,
  sanitizeUiImageUrl
} from './url-policy'

describe('url-policy', () => {
  it('allows only http and https in isHttpUrl', () => {
    expect(isHttpUrl('https://example.com/a')).toBe(true)
    expect(isHttpUrl('http://localhost:3000/')).toBe(true)
    for (const bad of [
      '',
      null,
      undefined,
      123,
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'chrome-extension://' + 'a'.repeat(32) + '/index.html',
      'devtools://devtools/bundled/inspector.html',
      'mailto:a@b.com',
      'ftp://example.com/'
    ]) {
      expect(isHttpUrl(bad), String(bad)).toBe(false)
    }
  })

  it('allows only http/https inner origins in isWebBlobUrl', () => {
    expect(isWebBlobUrl('blob:https://example.com/123')).toBe(true)
    expect(isWebBlobUrl('blob:http://localhost:8080/abc')).toBe(true)
    expect(isWebBlobUrl('blob:file:///etc/passwd')).toBe(false)
    expect(isWebBlobUrl('blob:chrome-extension://' + 'a'.repeat(32) + '/123')).toBe(false)
    expect(isWebBlobUrl('blob:null/123')).toBe(false)
  })

  it('identifies external OS app schemes while excluding dangerous internal schemes', () => {
    for (const extApp of ['zoommtg://zoom.us/join?confno=1', 'slack://open', 'vscode://file/a', 'tel:+15551234', 'msteams://meet']) {
      expect(isExternalAppScheme(extApp), extApp).toBe(true)
    }
    for (const notExt of [
      'https://example.com/',
      'http://example.com/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'devtools://devtools/bundled/inspector.html',
      'chrome://settings',
      'view-source:https://example.com',
      'blob:file:///etc/passwd',
      'about:blank',
      'chrome-extension://' + 'a'.repeat(32) + '/a.html',
      'search-ms:query=passwords',
      'ms-msdt:/id%20PCWDiagnostic',
      'ms-officecmd:open',
      'smb://attacker/share/a',
      'webdav://attacker/share/a',
      'dav://attacker/share/a',
      'rdp://attacker',
      'ms-appinstaller:?source=https://attacker.example/a.msix',
      'ms-settings:defaultapps',
      'mhtml:https://example.com/a',
      'ftp://example.com/file'
    ]) {
      expect(isExternalAppScheme(notExt), notExt).toBe(false)
    }
  })

  it('sanitizes UI image/favicon URLs and restricts UI file:// requests to Cooper renderer directory', () => {
    expect(sanitizeUiImageUrl('https://example.com/favicon.ico')).toBe('https://example.com/favicon.ico')
    expect(sanitizeUiImageUrl('http://localhost:3000/icon.png')).toBe('http://localhost:3000/icon.png')
    expect(sanitizeUiImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
    for (const bad of [
      '',
      null,
      'file:///etc/passwd',
      'file://attacker/share/icon.png',
      'javascript:alert(1)',
      'blob:https://example.com/123',
      'data:text/html,<script>alert(1)</script>',
      `data:image/png;base64,${'A'.repeat(300_000)}`
    ]) {
      expect(sanitizeUiImageUrl(bad), String(bad)).toBeNull()
    }

    const root = mkdtempSync(join(tmpdir(), 'cooper-ui-file-'))
    try {
      const rendererDir = join(root, 'renderer')
      mkdirSync(join(rendererDir, 'assets'), { recursive: true })
      const okFile = join(rendererDir, 'assets', 'logo.svg')
      const outsideFile = join(root, 'secret.png')
      writeFileSync(okFile, '<svg/>')
      writeFileSync(outsideFile, 'x')

      expect(isAllowedUiFileRequest(pathToFileURL(okFile).href, rendererDir)).toBe(true)
      expect(isAllowedUiFileRequest(pathToFileURL(outsideFile).href, rendererDir)).toBe(false)
      expect(isAllowedUiFileRequest('file://attacker/share/icon.png', rendererDir)).toBe(false)
      expect(isAllowedUiFileRequest('https://example.com/a.png', rendererDir)).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('enforces strict scheme allowlists in isAllowedWindowOpenUrl', () => {
    const ext = 'chrome-extension://' + 'a'.repeat(32) + '/page.html'
    expect(isAllowedWindowOpenUrl('https://example.com/')).toBe(true)
    expect(isAllowedWindowOpenUrl('http://example.com/')).toBe(true)
    expect(isAllowedWindowOpenUrl('about:blank', { allowBlank: true })).toBe(true)
    expect(isAllowedWindowOpenUrl('about:blank', { allowBlank: false })).toBe(false)
    expect(isAllowedWindowOpenUrl('blob:https://example.com/1', { allowWebBlob: true })).toBe(true)
    expect(isAllowedWindowOpenUrl('blob:file:///etc/passwd', { allowWebBlob: true })).toBe(false)
    expect(isAllowedWindowOpenUrl('file:///Users/me/b.html', { allowLocalFile: true })).toBe(true)
    expect(isAllowedWindowOpenUrl('file:///Users/me/b.html', { allowLocalFile: false })).toBe(false)
    expect(isAllowedWindowOpenUrl(ext, { canOpenExtension: () => true })).toBe(true)
    expect(isAllowedWindowOpenUrl(ext, { canOpenExtension: () => false })).toBe(false)

    for (const blocked of [
      'file:///etc/passwd',
      'view-source:file:///etc/passwd',
      'crx://extension-icon/' + 'a'.repeat(32) + '/32/2',
      'data:text/html,<script>alert(1)</script>',
      'javascript:alert(1)',
      'devtools://devtools/bundled/inspector.html',
      'chrome://settings',
      'filesystem:https://example.com/temporary/a.txt'
    ]) {
      expect(isAllowedWindowOpenUrl(blocked, { allowBlank: true, allowWebBlob: true }), blocked).toBe(false)
    }
  })

  it('blocks dangerous schemes while letting external app protocols reach confirmExternal', () => {
    expect(isAllowedPageNavigation('https://a.com/', 'https://b.com/')).toBe(true)
    expect(isAllowedPageNavigation('https://a.com/', 'zoommtg://zoom.us/join')).toBe(true)
    expect(isAllowedPageNavigation('https://a.com/', 'slack://open')).toBe(true)
    expect(isAllowedPageNavigation('https://a.com/', 'tel:+15551234')).toBe(true)
    expect(isAllowedPageNavigation('https://a.com/', 'file:///etc/passwd')).toBe(false)
    expect(isAllowedPageNavigation('file:///Users/me/a.html', 'file:///Users/me/b.html')).toBe(true)
    expect(isAllowedPageNavigation('https://a.com/', 'devtools://devtools/bundled/inspector.html')).toBe(false)
    expect(isAllowedPageNavigation('https://a.com/', 'chrome://settings')).toBe(false)
    expect(isAllowedPageNavigation('https://a.com/', 'data:text/html,hi')).toBe(false)
    expect(isAllowedPageNavigation('https://a.com/', 'javascript:alert(1)')).toBe(false)
    expect(isAllowedPageNavigation('https://a.com/', 'blob:file:///etc/passwd')).toBe(false)
    expect(isAllowedPageNavigation('https://a.com/', 'chrome-extension://' + 'a'.repeat(32) + '/x.html')).toBe(false)
    expect(
      isAllowedPageNavigation('https://a.com/', 'chrome-extension://' + 'a'.repeat(32) + '/x.html', {
        canOpenExtension: () => true
      })
    ).toBe(true)
  })
})
