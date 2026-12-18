import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReleaseChannel } from '../shared/types'

export function profileName(channel: ReleaseChannel): string {
  return channel === 'dev' ? 'Cooper Dev' : 'Cooper'
}

export function switchTarget(current: ReleaseChannel, requested: unknown) {
  if (current === 'stable' && requested === 'beta') return 'Cooper Beta'
  if (current === 'beta' && requested === 'stable') return 'Cooper'
  return null
}

// The waiting process relaunches itself. Never run an executable supplied over IPC.
function mailbox(profile: string, id: string) {
  return join(profile, '.switch-' + id)
}

export function requestProfile(app: Electron.App, channel: ReleaseChannel) {
  if (channel === 'dev') {
    const owned = app.requestSingleInstanceLock()
    if (!owned) app.quit()
    return owned
  }
  const profile = app.getPath('userData')
  const id = randomUUID()
  const dir = mailbox(profile, id)
  mkdirSync(dir, { mode: 0o700 })
  if (app.requestSingleInstanceLock({ channel, id })) {
    rmSync(dir, { recursive: true })
    return true
  }

  // Keep the waiting process out of both the database and Chromium's live session.
  app.setPath('userData', dir)
  app.setPath('sessionData', dir)
  const started = Date.now()
  const timer = setInterval(() => {
    const timeout = existsSync(join(dir, 'waiting')) ? 300000 : 10000
    if (existsSync(join(dir, 'switch'))) {
      const args = process.argv.slice(1).filter(arg => arg !== '--cooper-resume')
      app.relaunch({ args: [...args, '--cooper-resume'] })
    } else if (!existsSync(join(dir, 'cancel')) && Date.now() - started < timeout) return
    clearInterval(timer)
    app.quit()
  }, 100)
  app.once('quit', () => {
    clearInterval(timer)
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
    } catch {
      // Chromium can still hold temporary cache files open on Windows.
    }
  })
  return false
}

export function switchReply(profile: string, data: unknown) {
  if (!data || typeof data !== 'object' || !('id' in data) || !('channel' in data)) return
  if (typeof data.id !== 'string' || !/^[a-f0-9-]{36}$/.test(data.id)) return
  const dir = mailbox(profile, data.id)
  if (!existsSync(dir)) return
  return {
    channel: data.channel,
    send(value: 'waiting' | 'cancel' | 'switch') {
      try {
        writeFileSync(join(dir, value), '')
        return true
      } catch {
        return false // The requesting app has already closed.
      }
    }
  }
}
