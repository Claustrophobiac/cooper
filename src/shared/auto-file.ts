import type { Folder, PathWithNodes } from './types'

export function siteDomain(input: string): string | null {
  const value = input.trim()
  if (!value || /[\s\\]/.test(value)) return null
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
    if (url.username || url.password || !/^https?:$/.test(url.protocol)) return null
    const host = url.hostname.replace(/\.$/, '')
    if (host.length > 253 || !host.includes('.') || !host.split('.').every(
      part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)
    )) return null
    return host
  } catch {
    return null
  }
}

export function ruleError(domains: string[], folders: Folder[], folder: Folder): string | null {
  for (const domain of domains) {
    if (!domain || siteDomain(domain) !== domain) return 'Enter a valid domain, like github.com.'
    const owner = folders.find(f => f.id !== folder.id && f.spaceId === folder.spaceId && f.domains?.includes(domain))
    if (owner) return domain + ' is already assigned to “' + owner.name + '”.'
  }
  return null
}

export function destination(url: string, folders: Folder[]): Folder | undefined {
  if (!/^https?:\/\//i.test(url)) return
  const host = siteDomain(url)
  if (!host) return
  let best: Folder | undefined
  let length = 0
  for (const folder of folders) {
    for (const domain of folder.domains ?? []) {
      if (domain.length > length && (host === domain || host.endsWith('.' + domain))) {
        best = folder
        length = domain.length
      }
    }
  }
  return best
}

export function existingMatches(paths: PathWithNodes[], folders: Folder[], folder: Folder) {
  const rules = folders.map(f => f.id === folder.id ? folder : f)
  return paths.filter(path => {
    if (path.spaceId !== folder.spaceId || path.folderId || path.manualPlacement) return false
    const root = path.nodes.find(n => !n.parentId)
    return root && destination(root.url, rules)?.id === folder.id
  })
}
