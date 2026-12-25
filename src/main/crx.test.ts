import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { extractSafeCrxZip, readSignedCrx } from './crx'

const maker = generateKeyPairSync('rsa', { modulusLength: 2048 })
const store = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' })
type Pair = { publicKey: KeyObject; privateKey: KeyObject }

const der = (key: KeyObject) => key.export({ format: 'der', type: 'spki' })
const sha = (data: Buffer) => createHash('sha256').update(data).digest()
const STORE = sha(der(store.publicKey)).toString('hex')
const varint = (value: number): number[] => value < 128 ? [value] : [(value & 127) | 128, ...varint(value >>> 7)]
const field = (tag: number, data: Buffer) => Buffer.concat([Buffer.from([...varint(tag * 8 + 2), ...varint(data.length)]), data])
const uint = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out }

function crx({ signers = [[2, maker], [3, store]] as [number, Pair][], id = sha(der(maker.publicKey)).subarray(0, 16),
  contents = Buffer.from('zip'), after = undefined as Buffer | undefined, extra = Buffer.alloc(0), version = 3 } = {}): Buffer {
  const signed = field(1, id)
  const data = Buffer.concat([Buffer.from('CRX3 SignedData\0'), uint(signed.length), signed, contents])
  const header = Buffer.concat([
    ...signers.map(([tag, pair]) => field(tag, Buffer.concat([field(1, der(pair.publicKey)), field(2, sign('sha256', data, pair.privateKey))]))),
    field(10000, signed), extra
  ])
  return Buffer.concat([Buffer.from('Cr24'), uint(version), uint(header.length), header, after ?? contents])
}

describe('readSignedCrx', () => {
  it('reads an extension its maker and the store signed', () => {
    const result = readSignedCrx(crx(), STORE)
    expect(result.extensionId).toMatch(/^[a-p]{32}$/)
    expect(result.contents.toString()).toBe('zip')
    expect(result.publicKey).toEqual(der(maker.publicKey))
  })

  it.each([
    ['changed contents', crx({ after: Buffer.from('zap') }), /signature is not valid/],
    ['no store signature', crx({ signers: [[2, maker]] }), /Chrome Web Store/],
    ['another key posing as the store', crx({ signers: [[2, maker], [3, other]] }), /Chrome Web Store/],
    ['no maker signature', crx({ signers: [[3, store]] }), /its maker/],
    ["another extension's ID", crx({ id: Buffer.alloc(16) }), /its maker/],
    ['a key of the wrong type', crx({ signers: [[3, maker], [3, store]] }), /signature is not valid/],
    ['zip markers in the header', crx({ extra: field(4, Buffer.from('504b0506', 'hex')) }), /header/],
    ['the old format', crx({ version: 2 }), /format/],
    ['no signatures', crx({ signers: [] }), /its maker/],
    ['a cut off file', crx().subarray(0, 100), /header/],
    ['an empty file', Buffer.alloc(0), /format/]
  ])('refuses %s', (_name, file, message) => {
    expect(() => readSignedCrx(file, STORE)).toThrow(message)
  })
})

interface ZipSpec {
  name: string
  lfhName?: string
  data?: Buffer
  method?: 0 | 8
  externalAttr?: number
  flags?: number
  overrideUncompSize?: number
  overrideCrc?: number
}

function buildZip(entries: ZipSpec[]): Buffer {
  const localParts: Buffer[] = []
  const cdParts: Buffer[] = []
  let offset = 0

  for (const e of entries) {
    const raw = e.data ?? Buffer.alloc(0)
    const method = e.method ?? 0
    const compressed = method === 8 ? deflateRawSync(raw) : raw
    const nameBuf = Buffer.from(e.name, 'utf8')
    const lfhNameBuf = Buffer.from(e.lfhName ?? e.name, 'utf8')
    const entryCrc = (e.overrideCrc ?? crc32(raw)) >>> 0
    const uncompSize = e.overrideUncompSize ?? raw.length
    const flags = e.flags ?? 0
    const extAttr = e.externalAttr ?? 0

    const lfh = Buffer.alloc(30)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(20, 4)
    lfh.writeUInt16LE(flags, 6)
    lfh.writeUInt16LE(method, 8)
    lfh.writeUInt32LE(entryCrc, 14)
    lfh.writeUInt32LE(compressed.length, 18)
    lfh.writeUInt32LE(uncompSize, 22)
    lfh.writeUInt16LE(lfhNameBuf.length, 26)
    lfh.writeUInt16LE(0, 28)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE((3 << 8) | 20, 4) // Unix version made by
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(flags, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(entryCrc, 16)
    cd.writeUInt32LE(compressed.length, 20)
    cd.writeUInt32LE(uncompSize, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt32LE(extAttr, 38)
    cd.writeUInt32LE(offset, 42)

    localParts.push(lfh, lfhNameBuf, compressed)
    cdParts.push(cd, nameBuf)
    offset += lfh.length + lfhNameBuf.length + compressed.length
  }

  const cdBuf = Buffer.concat(cdParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, cdBuf, eocd])
}

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})
function makeDest(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-crx-zip-'))
  tempDirs.push(dir)
  return dir
}

describe('extractSafeCrxZip', () => {
  it('extracts valid stored, deflated, and Chrome Web Store style deflated-directory/data-descriptor files safely', () => {
    const dest = makeDest()
    const zip = buildZip([
      { name: 'manifest.json', data: Buffer.from(JSON.stringify({ name: 'Ok', version: '1.2.3' })), method: 8, flags: 0x0808 },
      { name: '_metadata/', method: 8, flags: 0x0808 },
      { name: '_metadata/verified_contents.json', data: Buffer.from('[]'), method: 8, flags: 0x0808 },
      { name: 'scripts/', method: 0 },
      { name: 'scripts/bg.js', data: Buffer.from('console.log(1)'), method: 0 }
    ])
    extractSafeCrxZip(zip, dest)
    expect(JSON.parse(readFileSync(join(dest, 'manifest.json'), 'utf8'))).toEqual({ name: 'Ok', version: '1.2.3' })
    expect(readFileSync(join(dest, '_metadata/verified_contents.json'), 'utf8')).toBe('[]')
    expect(readFileSync(join(dest, 'scripts/bg.js'), 'utf8')).toBe('console.log(1)')
  })

  it.each([
    ['parent traversal', '../evil.txt'],
    ['nested traversal', 'a/../../evil.txt'],
    ['absolute path', '/etc/passwd'],
    ['backslash traversal', 'a\\..\\evil.txt'],
    ['drive prefix', 'C:evil.txt'],
    ['dot segment', './manifest.json']
  ])('rejects path traversal (%s)', (_label, badName) => {
    const zip = buildZip([{ name: badName, data: Buffer.from('x') }])
    expect(() => extractSafeCrxZip(zip, makeDest())).toThrow(/Unsafe ZIP entry path/)
  })

  it('rejects Unix symlinks and special files', () => {
    const symlinkZip = buildZip([
      { name: 'link.txt', data: Buffer.from('/etc/passwd'), externalAttr: (0o120777 << 16) >>> 0 }
    ])
    expect(() => extractSafeCrxZip(symlinkZip, makeDest())).toThrow(/Symlinks/)

    const fifoZip = buildZip([
      { name: 'pipe', data: Buffer.alloc(0), externalAttr: (0o010644 << 16) >>> 0 }
    ])
    expect(() => extractSafeCrxZip(fifoZip, makeDest())).toThrow(/Symlinks/)
  })

  it('rejects exact and case-insensitive duplicate entries and file/dir collisions', () => {
    const dup = buildZip([
      { name: 'manifest.json', data: Buffer.from('{"version":"1.0"}') },
      { name: 'MANIFEST.JSON', data: Buffer.from('{"version":"1.0"}') }
    ])
    expect(() => extractSafeCrxZip(dup, makeDest())).toThrow(/Duplicate/)

    const collision = buildZip([
      { name: 'foo', data: Buffer.from('file') },
      { name: 'foo/bar.js', data: Buffer.from('nested') }
    ])
    expect(() => extractSafeCrxZip(collision, makeDest())).toThrow(/Conflicting/)
  })

  it('rejects LFH/CD filename differentials, CRC mismatches, encrypted entries, and unsafe manifest versions', () => {
    const diff = buildZip([{ name: 'safe.js', lfhName: 'evil.js', data: Buffer.from('1') }])
    expect(() => extractSafeCrxZip(diff, makeDest())).toThrow(/Mismatched/)

    const badCrc = buildZip([{ name: 'a.js', data: Buffer.from('abc'), overrideCrc: 0xdeadbeef }])
    expect(() => extractSafeCrxZip(badCrc, makeDest())).toThrow(/CRC-32/)

    const encrypted = buildZip([{ name: 'a.js', data: Buffer.from('abc'), flags: 0x1 }])
    expect(() => extractSafeCrxZip(encrypted, makeDest())).toThrow(/Encrypted/)

    const badVersion = buildZip([
      { name: 'manifest.json', data: Buffer.from(JSON.stringify({ name: 'X', version: '../../evil' })) }
    ])
    expect(() => extractSafeCrxZip(badVersion, makeDest())).toThrow(/manifest version/)
  })

  it('rejects zip bombs exceeding per-file, total size, or entry count limits', () => {
    const bomb = buildZip([{ name: 'big.txt', data: Buffer.alloc(4096, 0x41), method: 8 }])
    expect(() => extractSafeCrxZip(bomb, makeDest(), { maxFileSize: 1024 })).toThrow(/size limits/)
    expect(() => extractSafeCrxZip(bomb, makeDest(), { maxTotalSize: 2048 })).toThrow(/size limits/)

    // Spoofed small declared uncompSize on a larger deflate stream
    const liarBomb = buildZip([
      { name: 'liar.txt', data: Buffer.alloc(4096, 0x41), method: 8, overrideUncompSize: 10 }
    ])
    expect(() => extractSafeCrxZip(liarBomb, makeDest(), { maxFileSize: 1024 })).toThrow(/size limits/)
    expect(() => extractSafeCrxZip(liarBomb, makeDest())).toThrow(/size mismatch/)

    const tooMany = buildZip([
      { name: 'a.txt', data: Buffer.from('1') },
      { name: 'b.txt', data: Buffer.from('2') },
      { name: 'c.txt', data: Buffer.from('3') }
    ])
    expect(() => extractSafeCrxZip(tooMany, makeDest(), { maxEntries: 2 })).toThrow(/too many entries/)
  })
})
