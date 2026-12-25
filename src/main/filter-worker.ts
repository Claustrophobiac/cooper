import { FiltersEngine, Request } from '@ghostery/adblocker'
import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'

export interface FilterWorkerInput {
  basePath: string
  full: boolean
  fixes: string
  lists?: string[]
  resources?: string
}

export type FilterWorkerResult =
  | { needsFull: true }
  | { base?: Uint8Array; active: Uint8Array }

async function build({ basePath, full, fixes, lists, resources }: FilterWorkerInput): Promise<FilterWorkerResult> {
  let engine: FiltersEngine | undefined
  if (!full && !lists) {
    try {
      engine = FiltersEngine.deserialize(await readFile(basePath))
    } catch {
      return { needsFull: true }
    }
  }
  let base: Uint8Array | undefined
  if (!engine) {
    if (!lists || !resources) return { needsFull: true }
    engine = FiltersEngine.parse(lists.join('\n'))
    engine.updateResources(resources, String(resources.length))
    base = engine.serialize()
  }
  // Start from the unmodified base each time so expired exceptions disappear.
  if (!engine.updateFromDiff({ added: fixes.split('\n') })) throw new Error('No usable quick fixes')
  const probe = Request.fromRawDetails({
    url: 'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    sourceUrl: 'https://example.com/',
    type: 'script'
  })
  if (!engine.resources.scriptlets.length || !engine.match(probe).match) {
    throw new Error('Filter validation failed')
  }
  return { base, active: engine.serialize() }
}

void build(workerData as FilterWorkerInput).then((result) => parentPort!.postMessage(result))
