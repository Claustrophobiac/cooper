import { adsAndTrackingLists, FiltersEngine, Request } from '@ghostery/adblocker'
import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'

// Use the publisher's live feed for time-sensitive fixes, without also loading
// Ghostery's older snapshot of the same rules.
const quickUrl = 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt'
const lists = adsAndTrackingLists.filter(url => !url.endsWith('/quick-fixes.txt'))

async function download(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' })
  if (!response.ok) throw new Error(`Filter download failed (${response.status})`)
  const text = await response.text()
  if (url.endsWith('.json')) {
    if (!JSON.parse(text).scriptlets?.length) throw new Error('Missing filter resources')
  } else if (!/^(?:!|\[Adblock)/.test(text) || !/^[^!\s\[]/m.test(text)) {
    throw new Error('Invalid filter list')
  }
  return new Response(text)
}

async function build({ basePath, full }: { basePath: string; full: boolean }) {
  let engine: FiltersEngine | undefined
  if (!full) {
    try {
      engine = FiltersEngine.deserialize(await readFile(basePath))
    } catch {
      // Missing or incompatible base. Fetch it before applying quick fixes.
    }
  }
  let base: Uint8Array | undefined
  if (!engine) {
    engine = await FiltersEngine.fromLists(download, lists)
    base = engine.serialize()
  }
  // Start from the unmodified base each time so expired exceptions disappear.
  const fixes = await (await download(quickUrl)).text()
  if (!engine.updateFromDiff({ added: fixes.split('\n') })) throw new Error('No usable quick fixes')
  const probe = Request.fromRawDetails({
    url: 'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    sourceUrl: 'https://example.com/', type: 'script'
  })
  if (!engine.resources.scriptlets.length || !engine.match(probe).match) {
    throw new Error('Filter validation failed')
  }
  return { base, active: engine.serialize() }
}

void build(workerData).then(result => parentPort!.postMessage(result))
