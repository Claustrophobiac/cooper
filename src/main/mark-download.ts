import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * Marks a file as coming from the internet, so macOS and Windows warn before running it.
 * Electron doesn't do this for downloads. The address isn't recorded.
 */
export async function markDownloaded(path: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  try {
    if (platform === 'darwin') {
      const time = Math.floor(Date.now() / 1000).toString(16)
      await run('/usr/bin/xattr', ['-w', 'com.apple.quarantine', `0081;${time};Cooper;${randomUUID().toUpperCase()}`, path], { timeout: 5000 })
    } else if (platform === 'win32') {
      await writeFile(path + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n')
    }
  } catch (err) {
    // Some drives can't hold the mark. The download itself is fine.
    console.error('[downloads] could not mark file as downloaded', err)
  }
}
