// Saves today's GitHub download totals as one line of a CSV file.
// GitHub only reports running totals, so growth needs a daily copy.
// Usage: node scripts/download-stats.mjs downloads.csv
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) throw new Error('Usage: node scripts/download-stats.mjs <file.csv>')

const repo = process.env.GITHUB_REPOSITORY ?? 'Claustrophobiac/cooper'
const token = process.env.GITHUB_TOKEN
const header = 'date,mac,windows,linux,mac_likely,windows_likely,linux_likely'

const releases = []
for (let page = 1; ; page++) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, {
    headers: { Accept: 'application/vnd.github+json', ...(token && { Authorization: `Bearer ${token}` }) }
  })
  if (!res.ok) throw new Error(`GitHub API ${res.status}`)
  const batch = await res.json()
  releases.push(...batch)
  if (batch.length < 100) break
}
if (!releases.length) throw new Error('GitHub returned no releases')

const system = (name) =>
  name.endsWith('.dmg') ? 'mac' : name.endsWith('.exe') ? 'windows' : /\.(AppImage|deb|rpm)$/.test(name) ? 'linux' : null

const total = { mac: 0, windows: 0, linux: 0 }
const likely = { mac: 0, windows: 0, linux: 0 }
for (const release of releases) {
  if (release.draft) continue
  const installers = release.assets.filter((a) => system(a.name))
  // Bots fetch every file about equally, so the middle count in a release is
  // roughly how many bots came by. Only what's above it is likely a person.
  const counts = installers.map((a) => a.download_count).sort((a, b) => a - b)
  const bots = counts.length > 4 ? counts[Math.floor(counts.length / 2)] : 0
  for (const a of installers) {
    total[system(a.name)] += a.download_count
    likely[system(a.name)] += Math.max(0, a.download_count - bots)
  }
}

const date = new Date().toISOString().slice(0, 10)
const row = [date, total.mac, total.windows, total.linux, likely.mac, likely.windows, likely.linux].join(',')
// Running twice in a day replaces that day's line.
const old = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').slice(1) : []
writeFileSync(file, [header, ...old.filter((line) => line && !line.startsWith(date + ',')), row].join('\n') + '\n')
console.log(`${header}\n${row}`)
