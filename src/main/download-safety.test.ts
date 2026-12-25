import { describe, expect, it } from 'vitest'
import { DownloadBurstGuard, isDangerousDownload, sanitizeDownloadFilename } from './download-safety'

describe('download-safety', () => {
  it('strips BiDi RLO spoofing, path separators, control chars, leading/trailing dots, and Windows device names', () => {
    // Classic Right-to-Left Override extension spoofing: "invoice\u202egnp.exe"
    expect(sanitizeDownloadFilename('invoice\u202egnp.exe')).toBe('invoicegnp.exe')
    expect(sanitizeDownloadFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeDownloadFilename('..\\evil.bat')).toBe('evil.bat')
    expect(sanitizeDownloadFilename('.bashrc')).toBe('bashrc')
    expect(sanitizeDownloadFilename('report.exe . . ')).toBe('report.exe')
    expect(sanitizeDownloadFilename('CON.txt')).toBe('_CON.txt')
    expect(sanitizeDownloadFilename('NUL')).toBe('_NUL')
    expect(sanitizeDownloadFilename('   ...   ')).toBe('download')
    expect(sanitizeDownloadFilename(`a`.repeat(250) + '.pdf').length).toBeLessThanOrEqual(200)
    expect(sanitizeDownloadFilename(`a`.repeat(250) + '.pdf').endsWith('.pdf')).toBe(true)
  })

  it('flags dangerous executable/installer/script file types and allows benign documents/media', () => {
    for (const bad of [
      'installer.dmg',
      'update.pkg',
      'run.command',
      'script.sh',
      'setup.exe',
      'payload.msi',
      'macro.vbs',
      'helper.ps1',
      'app.jar',
      'invoice\u202efdp.exe',
      'doc.js.',
      'shell.terminal',
      'run.tool',
      'link.inetloc',
      'link.webloc',
      'shortcut.url',
      'app.desktop',
      'profile.mobileconfig',
      'disk.iso',
      'disk.img',
      'help.chm',
      'addon.xll',
      'silent.pyw'
    ]) {
      expect(isDangerousDownload(bad), bad).toBe(true)
    }
    for (const ok of ['report.pdf', 'photo.png', 'archive.zip', 'notes.txt', 'data.csv', 'video.mp4']) {
      expect(isDangerousDownload(ok), ok).toBe(false)
    }
  })

  it('throttles rapid automatic downloads from the same page and honors approval', () => {
    const guard = new DownloadBurstGuard(2, 10_000, 60_000)
    const page = {}
    expect(guard.check(page, 1000)).toBe('allow')
    expect(guard.check(page, 2000)).toBe('allow')
    expect(guard.check(page, 3000)).toBe('prompt')
    // Once window passes, allowed again
    expect(guard.check(page, 15_000)).toBe('allow')
    expect(guard.check(page, 16_000)).toBe('allow')
    expect(guard.check(page, 17_000)).toBe('prompt')
    // Approving allows subsequent burst
    guard.approve(page, 17_000)
    expect(guard.check(page, 17_100)).toBe('allow')
    expect(guard.check(page, 17_200)).toBe('allow')
    expect(guard.check(page, 17_300)).toBe('allow')

    // Origin string keys share burst budget across popups from the same site
    expect(guard.check('https://flood.example', 1000)).toBe('allow')
    expect(guard.check('https://flood.example', 2000)).toBe('allow')
    expect(guard.check('https://flood.example', 3000)).toBe('prompt')
    expect(guard.check('https://other.example', 3000)).toBe('allow')
  })
})
