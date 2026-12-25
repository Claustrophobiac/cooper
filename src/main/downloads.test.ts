import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const showMessageBoxMock = vi.fn()
const showSaveDialogMock = vi.fn()
const markDownloadedMock = vi.fn(async (_path: string) => {})

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir() },
  dialog: {
    showMessageBox: (...args: unknown[]) => showMessageBoxMock(...args),
    showSaveDialog: (...args: unknown[]) => showSaveDialogMock(...args)
  },
  shell: { openPath: vi.fn(), showItemInFolder: vi.fn() }
}))

vi.mock('./mark-download', () => ({
  markDownloaded: (path: string) => markDownloadedMock(path)
}))

import { Downloads } from './downloads'

class FakeDownloadItem extends EventEmitter {
  private savePath = ''
  private paused = false
  private cancelled = false
  private received = 0
  constructor(
    private filename: string,
    private url: string,
    private total: number
  ) {
    super()
  }
  getFilename() { return this.filename }
  getURL() { return this.url }
  getTotalBytes() { return this.total }
  getReceivedBytes() { return this.received }
  getSavePath() { return this.savePath }
  setSavePath(p: string) { this.savePath = p }
  setSaveDialogOptions() {}
  pause() { this.paused = true }
  resume() { this.paused = false }
  isPaused() { return this.paused }
  cancel() {
    if (this.cancelled) return
    this.cancelled = true
  }
  /** Simulates Electron completing a tiny payload to disk even after item.pause() was called. */
  completeOnDisk(bytes: Buffer) {
    this.received = bytes.length
    writeFileSync(this.savePath, bytes)
    this.emit('done', {}, 'completed')
  }
}

const dirs: string[] = []
afterEach(() => {
  showMessageBoxMock.mockReset()
  showSaveDialogMock.mockReset()
  markDownloadedMock.mockClear()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Downloads quarantine & confirmation safety', () => {
  it('deletes a small dangerous download when Discard is clicked even if it finished while paused', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-dl-discard-'))
    dirs.push(dir)

    let resolvePrompt!: (v: { response: number }) => void
    showMessageBoxMock.mockReturnValue(new Promise((r) => { resolvePrompt = r }))

    const ses = new EventEmitter()
    const dl = new Downloads(() => ({ downloadsDir: dir, askWhereToSave: false }), () => {})
    dl.hook(ses as never)

    const wc = { id: 1, isDestroyed: () => false, getURL: () => 'https://evil.example/page' }
    const item = new FakeDownloadItem('a.command', 'https://evil.example/a.command', 7)
    ses.emit('will-download', { preventDefault() {} }, item, wc)

    // Small 7-byte payload finishes writing before the user answers the prompt.
    item.completeOnDisk(Buffer.from('#!/bin/'))

    // Must NOT be reported as completed yet, and must NOT exist at the final filename.
    expect(existsSync(join(dir, 'a.command'))).toBe(false)
    expect(dl.list()[0]?.state).toBe('progressing')
    expect(dl.list()[0]?.savePath).toBe('')

    // User clicks Discard (button index 1).
    resolvePrompt({ response: 1 })
    await new Promise((r) => setTimeout(r, 20))

    expect(readdirSync(dir)).toEqual([])
    expect(dl.list()).toEqual([])
    expect(markDownloadedMock).not.toHaveBeenCalled()
  })

  it('renames a small dangerous download from quarantine to its final path when Keep is clicked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-dl-keep-'))
    dirs.push(dir)

    let resolvePrompt!: (v: { response: number }) => void
    showMessageBoxMock.mockReturnValue(new Promise((r) => { resolvePrompt = r }))

    const ses = new EventEmitter()
    const dl = new Downloads(() => ({ downloadsDir: dir, askWhereToSave: false }), () => {})
    dl.hook(ses as never)

    const wc = { id: 2, isDestroyed: () => false, getURL: () => 'https://trusted.example/' }
    const item = new FakeDownloadItem('tool.command', 'https://trusted.example/tool.command', 11)
    ses.emit('will-download', { preventDefault() {} }, item, wc)
    item.completeOnDisk(Buffer.from('#!/bin/sh\n'))

    expect(existsSync(join(dir, 'tool.command'))).toBe(false)

    // User clicks Keep (button index 0).
    resolvePrompt({ response: 0 })
    await new Promise((r) => setTimeout(r, 20))

    expect(existsSync(join(dir, 'tool.command'))).toBe(true)
    expect(readFileSync(join(dir, 'tool.command'), 'utf8')).toBe('#!/bin/sh\n')
    expect(readdirSync(dir)).toEqual(['tool.command'])
    expect(dl.list()[0]?.state).toBe('completed')
    expect(dl.list()[0]?.savePath).toBe(join(dir, 'tool.command'))
    // OS quarantine attribute is applied to the quarantined file BEFORE it is renamed into place.
    expect(markDownloadedMock).toHaveBeenCalledTimes(1)
    expect(markDownloadedMock.mock.calls[0][0]).toContain('.cooper-unverified-')
  })

  it.each(['kept', 'discarded', 'closed'])('warns before asking where to save a dangerous file (%s)', async outcome => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-dl-ask-'))
    dirs.push(dir)
    const chosen = join(dir, 'renamed.command')
    showMessageBoxMock.mockResolvedValue({ response: outcome === 'discarded' ? 1 : 0 })
    showSaveDialogMock.mockResolvedValue(outcome === 'closed' ? { canceled: true } : { canceled: false, filePath: chosen })

    const ses = new EventEmitter()
    const dl = new Downloads(() => ({ downloadsDir: dir, askWhereToSave: true }), () => {})
    dl.hook(ses as never)
    const wc = { id: 3, isDestroyed: () => false, getURL: () => 'https://site.example/' }
    const item = new FakeDownloadItem('tool.command', 'https://site.example/tool.command', 4)
    ses.emit('will-download', { preventDefault() {} }, item, wc)
    item.completeOnDisk(Buffer.from('echo'))
    await new Promise((r) => setTimeout(r, 20))

    expect(showMessageBoxMock).toHaveBeenCalledTimes(1)
    expect(showSaveDialogMock).toHaveBeenCalledTimes(outcome === 'discarded' ? 0 : 1)
    expect(readdirSync(dir)).toEqual(outcome === 'kept' ? ['renamed.command'] : [])
    expect(dl.list().map(d => d.savePath)).toEqual(outcome === 'kept' ? [chosen] : [])
  })

  it('cleans up only this profile’s own orphaned quarantine files without touching concurrent instances’ downloads, and still prompts for dangerous burst downloads when askWhereToSave is enabled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-dl-sweep-'))
    dirs.push(dir)
    const ownOrphan = join(dir, '.cooper-unverified-own-interrupted-id.download')
    const siblingActive = join(dir, '.cooper-unverified-other-instance-id.download')
    writeFileSync(ownOrphan, 'leftover')
    writeFileSync(siblingActive, 'in-progress-in-beta')

    showMessageBoxMock
      .mockResolvedValueOnce({ response: 0 }) // Allow burst
      .mockResolvedValueOnce({ response: 1 }) // Discard dangerous .command

    const history = {
      load: () => [
        {
          id: 'own-interrupted-id',
          filename: 'crashed.dmg',
          url: 'https://site.example/crashed.dmg',
          state: 'progressing' as const,
          received: 8,
          total: 100,
          savePath: '',
          startedAt: Date.now() - 60_000
        }
      ],
      save: () => {},
      remove: () => {}
    }

    const ses = new EventEmitter()
    const onStart = vi.fn()
    const dl = new Downloads(() => ({ downloadsDir: dir, askWhereToSave: true }), () => {}, onStart, history)
    dl.hook(ses as never)
    await new Promise((r) => setTimeout(r, 20))
    expect(existsSync(ownOrphan)).toBe(false)
    expect(existsSync(siblingActive)).toBe(true)

    const wc = { id: 9, isDestroyed: () => false, getURL: () => 'https://site.example/' }
    for (let i = 1; i <= 2; i++) {
      const it = new FakeDownloadItem(`doc${i}.txt`, `https://site.example/doc${i}.txt`, 1)
      ses.emit('will-download', { preventDefault() {} }, it, wc)
    }
    // 3rd automatic download is dangerous (.command) while askWhereToSave=true -> must still prompt Keep/Discard!
    const bad = new FakeDownloadItem('payload.command', 'https://site.example/payload.command', 5)
    ses.emit('will-download', { preventDefault() {} }, bad, wc)
    bad.completeOnDisk(Buffer.from('echo '))
    await new Promise((r) => setTimeout(r, 30))

    expect(showMessageBoxMock).toHaveBeenCalledTimes(2)
    expect(onStart).toHaveBeenCalledTimes(3)
    expect(existsSync(join(dir, 'payload.command'))).toBe(false)
    expect(existsSync(siblingActive)).toBe(true)
  })

  it('blocks drive-by burst downloads across popups from the same origin and deletes quarantined bytes on Block', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-dl-burst-'))
    dirs.push(dir)

    let resolvePrompt!: (v: { response: number }) => void
    showMessageBoxMock.mockReturnValue(new Promise((r) => { resolvePrompt = r }))

    const ses = new EventEmitter()
    const dl = new Downloads(() => ({ downloadsDir: dir, askWhereToSave: false }), () => {})
    dl.hook(ses as never)

    // Three different WebContents (e.g. page + 2 popups) on the same origin.
    const makeWc = (id: number) => ({ id, isDestroyed: () => false, getURL: () => 'https://spam.example/dl' })
    for (let i = 1; i <= 2; i++) {
      const it = new FakeDownloadItem(`f${i}.txt`, `https://spam.example/f${i}.txt`, 3)
      ses.emit('will-download', { preventDefault() {} }, it, makeWc(i))
      it.completeOnDisk(Buffer.from('abc'))
    }
    // 3rd automatic download from a popup on the SAME origin triggers the burst prompt & quarantine!
    const third = new FakeDownloadItem('f3.txt', 'https://spam.example/f3.txt', 3)
    ses.emit('will-download', { preventDefault() {} }, third, makeWc(3))
    third.completeOnDisk(Buffer.from('xyz'))

    expect(existsSync(join(dir, 'f3.txt'))).toBe(false)
    resolvePrompt({ response: 1 }) // Block
    await new Promise((r) => setTimeout(r, 20))

    expect(existsSync(join(dir, 'f3.txt'))).toBe(false)
    expect(readdirSync(dir).sort()).toEqual(['f1.txt', 'f2.txt'])
  })
})
