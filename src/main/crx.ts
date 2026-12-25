import { createHash, createPublicKey, verify } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'

/** SHA-256 of the key the Chrome Web Store signs every extension with (kPublisherKeyHash in Chromium's crx_verifier.cc). */
export const STORE_KEY_HASH = '61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf'

const SIGNATURE_CONTEXT = Buffer.from('CRX3 SignedData\0')
/** Zip markers. Inside the header they could make an unzipper read other files than the signed ones. */
const ZIP_ENDS = ['504b0506', '504b0607', '504b0606'].map(hex => Buffer.from(hex, 'hex'))

const SIG_EOCD = 0x06054b50
const SIG_CD = 0x02014b50
const SIG_LFH = 0x04034b50
const UNIX_TYPE_MASK = 0o170000
const UNIX_SYMLINK = 0o120000
const UNIX_REG = 0o100000
const UNIX_DIR = 0o040000
const CHROME_VERSION_RE = /^\d+(?:\.\d+){0,3}$/

export interface CrxExtractLimits {
  maxEntries?: number
  maxFileSize?: number
  maxTotalSize?: number
}

const DEFAULT_MAX_ENTRIES = 25_000
const DEFAULT_MAX_FILE_SIZE = 50 * 1024 * 1024
const DEFAULT_MAX_TOTAL_SIZE = 512 * 1024 * 1024

interface Proof { key: Buffer; signature: Buffer; type: 'rsa' | 'ec' }

/** The length-delimited fields of a protobuf message, which is all a CRX header uses. */
function fields(data: Buffer): [number, Buffer][] {
  const out: [number, Buffer][] = []
  let at = 0
  const varint = () => {
    let value = 0
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = data[at++]
      if (byte === undefined) break
      value += (byte & 0x7f) * 2 ** shift
      if (byte < 0x80) return value
    }
    throw new Error('Invalid CRX header')
  }
  while (at < data.length) {
    const tag = varint()
    const length = (tag & 7) === 2 ? varint() : -1
    if (length < 0 || at + length > data.length) throw new Error('Invalid CRX header')
    out.push([tag >>> 3, data.subarray(at, at += length)])
  }
  return out
}

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const toId = (hex: string) => hex.slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)))

/**
 * Reads a downloaded extension, and throws unless its maker and the Chrome Web Store both signed it.
 * Follows Chromium's crx_verifier.cc. electron-chrome-web-store only compares the ID written in the
 * file, so electron.vite.config.ts swaps this in for its parser.
 */
export function readSignedCrx(file: Buffer, storeKeyHash = STORE_KEY_HASH): {
  extensionId: string; version: number; header: Buffer; contents: Buffer; publicKey: Buffer
} {
  if (file.length < 12 || file.toString('latin1', 0, 4) !== 'Cr24' || file.readUInt32LE(4) !== 3) throw new Error('Invalid CRX format')
  const end = 12 + file.readUInt32LE(8)
  if (end > file.length) throw new Error('Invalid CRX header')
  const header = file.subarray(12, end)
  const contents = file.subarray(end)
  if (ZIP_ENDS.some(marker => header.includes(marker))) throw new Error('Invalid CRX header')

  const proofs: Proof[] = []
  let signed: Buffer | undefined
  for (const [tag, value] of fields(header)) {
    if (tag === 10000) signed = value
    if (tag !== 2 && tag !== 3) continue
    const proof = new Map(fields(value))
    proofs.push({ key: proof.get(1) ?? Buffer.alloc(0), signature: proof.get(2) ?? Buffer.alloc(0), type: tag === 2 ? 'rsa' : 'ec' })
  }
  const id = signed && new Map(fields(signed)).get(1)
  if (!signed || id?.length !== 16) throw new Error('Invalid CRX signed data')

  const extensionId = toId(id.toString('hex'))
  const maker = proofs.find(proof => toId(sha256(proof.key)) === extensionId)
  if (!maker) throw new Error('The extension is not signed by its maker')
  if (!proofs.some(proof => sha256(proof.key) === storeKeyHash)) throw new Error('The extension is not signed by the Chrome Web Store')

  const size = Buffer.alloc(4)
  size.writeUInt32LE(signed.length)
  const data = Buffer.concat([SIGNATURE_CONTEXT, size, signed, contents])
  for (const { key, signature, type } of proofs) {
    const publicKey = createPublicKey({ key, format: 'der', type: 'spki' })
    if (publicKey.asymmetricKeyType !== type || !verify('sha256', data, publicKey, signature)) {
      throw new Error('The extension signature is not valid')
    }
  }
  return { extensionId, version: 3, header, contents, publicKey: maker.key }
}

function findEocdOffset(zip: Buffer): number {
  const minOffset = Math.max(0, zip.length - 65557)
  for (let i = zip.length - 22; i >= minOffset; i--) {
    if (zip.readUInt32LE(i) !== SIG_EOCD) continue
    const commentLen = zip.readUInt16LE(i + 20)
    if (i + 22 + commentLen === zip.length) return i
  }
  throw new Error('Invalid CRX ZIP archive')
}

function normalizeEntryPath(rawName: string): { normalized: string; isDir: boolean } {
  if (!rawName || /[\x00-\x1f\x7f]/.test(rawName)) throw new Error('Invalid ZIP entry name')
  if (rawName.includes('\\') || rawName.startsWith('/') || /^[a-zA-Z]:/.test(rawName)) {
    throw new Error('Unsafe ZIP entry path')
  }
  const isDir = rawName.endsWith('/')
  const trimmed = isDir ? rawName.slice(0, -1) : rawName
  if (!trimmed) throw new Error('Invalid ZIP entry name')
  const parts = trimmed.split('/')
  for (const part of parts) {
    if (!part || part === '.' || part === '..') throw new Error('Unsafe ZIP entry path')
  }
  return { normalized: parts.join('/'), isDir }
}

function assertContainedDir(realDest: string, dirPath: string): void {
  const rel = relative(realDest, dirPath)
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe ZIP extraction target')
  const resolved = realpathSync(dirPath)
  const realRel = relative(realDest, resolved)
  if (realRel.startsWith('..') || isAbsolute(realRel)) throw new Error('ZIP symlink escape detected')
}

function ensureSafeDirChain(realDest: string, relDir: string): void {
  if (!relDir || relDir === '.') return
  const parts = relDir.split('/').filter(Boolean)
  let current = realDest
  for (const part of parts) {
    current = join(current, part)
    try {
      const st = lstatSync(current)
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('Unsafe ZIP directory target')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      mkdirSync(current, { mode: 0o755 })
    }
    assertContainedDir(realDest, current)
  }
}

/**
 * Extracts a CRX ZIP payload without adm-zip, defending against Zip Slip path traversal,
 * symlink entries, LFH/CD differentials, duplicate/case-colliding entries, and zip bombs.
 */
export function extractSafeCrxZip(zip: Buffer, destPath: string, limits: CrxExtractLimits = {}): void {
  const maxEntries = limits.maxEntries ?? DEFAULT_MAX_ENTRIES
  const maxFileSize = limits.maxFileSize ?? DEFAULT_MAX_FILE_SIZE
  const maxTotalSize = limits.maxTotalSize ?? DEFAULT_MAX_TOTAL_SIZE

  if (zip.length < 22) throw new Error('Invalid CRX ZIP archive')
  const eocdOffset = findEocdOffset(zip)
  const diskNumber = zip.readUInt16LE(eocdOffset + 4)
  const cdDisk = zip.readUInt16LE(eocdOffset + 6)
  const diskEntries = zip.readUInt16LE(eocdOffset + 8)
  const totalEntries = zip.readUInt16LE(eocdOffset + 10)
  const cdSize = zip.readUInt32LE(eocdOffset + 12)
  const cdOffset = zip.readUInt32LE(eocdOffset + 16)

  if (diskNumber !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new Error('Unsupported multi-disk CRX ZIP')
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('Unsupported ZIP64 CRX archive')
  }
  if (totalEntries > maxEntries) throw new Error('CRX archive has too many entries')
  if (cdOffset + cdSize > eocdOffset) throw new Error('Invalid CRX ZIP central directory')

  mkdirSync(destPath, { recursive: true })
  const realDest = realpathSync(destPath)

  const seenLower = new Set<string>()
  const filePathsLower = new Set<string>()
  const dirPathsLower = new Set<string>()
  let totalUncompressed = 0
  let manifestBuf: Buffer | null = null
  let pos = cdOffset

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > cdOffset + cdSize || zip.readUInt32LE(pos) !== SIG_CD) {
      throw new Error('Corrupt CRX ZIP central directory')
    }
    const flags = zip.readUInt16LE(pos + 8)
    const method = zip.readUInt16LE(pos + 10)
    const expectedCrc = zip.readUInt32LE(pos + 16)
    const compSize = zip.readUInt32LE(pos + 20)
    const uncompSize = zip.readUInt32LE(pos + 24)
    const nameLen = zip.readUInt16LE(pos + 28)
    const extraLen = zip.readUInt16LE(pos + 30)
    const commentLen = zip.readUInt16LE(pos + 32)
    const externalAttr = zip.readUInt32LE(pos + 38)
    const lfhOffset = zip.readUInt32LE(pos + 42)
    const headerEnd = pos + 46 + nameLen + extraLen + commentLen
    if (headerEnd > cdOffset + cdSize) throw new Error('Truncated CRX ZIP entry header')

    if ((flags & 0x1) !== 0) throw new Error('Encrypted CRX ZIP entries are not allowed')
    if (method !== 0 && method !== 8) throw new Error('Unsupported CRX ZIP compression method')

    const unixType = (externalAttr >>> 16) & UNIX_TYPE_MASK
    if (unixType === UNIX_SYMLINK || (unixType !== 0 && unixType !== UNIX_REG && unixType !== UNIX_DIR)) {
      throw new Error('Symlinks and special files are not allowed in CRX archives')
    }

    const rawName = zip.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos = headerEnd
    const { normalized, isDir } = normalizeEntryPath(rawName)
    const lower = normalized.toLowerCase()

    if (seenLower.has(lower)) throw new Error(`Duplicate CRX ZIP entry: ${normalized}`)
    seenLower.add(lower)

    // Reject file/directory prefix collisions (e.g. file "a" and entry "a/b").
    const segments = lower.split('/')
    for (let depth = 1; depth < segments.length; depth++) {
      const prefix = segments.slice(0, depth).join('/')
      if (filePathsLower.has(prefix)) throw new Error(`Conflicting CRX ZIP entry path: ${normalized}`)
      dirPathsLower.add(prefix)
    }
    if (isDir) {
      if (filePathsLower.has(lower)) throw new Error(`Conflicting CRX ZIP entry path: ${normalized}`)
      dirPathsLower.add(lower)
    } else {
      if (dirPathsLower.has(lower)) throw new Error(`Conflicting CRX ZIP entry path: ${normalized}`)
      filePathsLower.add(lower)
    }

    // Validate Local File Header consistency (prevents LFH vs CD parser differentials).
    if (lfhOffset + 30 > cdOffset || zip.readUInt32LE(lfhOffset) !== SIG_LFH) {
      throw new Error('Corrupt CRX ZIP local file header')
    }
    const lfhMethod = zip.readUInt16LE(lfhOffset + 8)
    const lfhNameLen = zip.readUInt16LE(lfhOffset + 26)
    const lfhExtraLen = zip.readUInt16LE(lfhOffset + 28)
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen
    const dataEnd = dataStart + compSize
    if (lfhMethod !== method || dataEnd > cdOffset) {
      throw new Error('Mismatched CRX ZIP local file header')
    }
    const lfhRawName = zip.subarray(lfhOffset + 30, lfhOffset + 30 + lfhNameLen).toString('utf8')
    if (lfhRawName !== rawName) throw new Error('Mismatched CRX ZIP entry name')

    if (isDir) {
      // Chrome Web Store CRX3 ZIPs commonly deflate empty directories (method 8, compSize 2, uncompSize 0).
      if (uncompSize !== 0) throw new Error('Invalid CRX ZIP directory entry')
      if (method === 0 && compSize !== 0) throw new Error('Invalid CRX ZIP directory entry')
      if (method === 8 && compSize > 0) {
        const inflated = inflateRawSync(zip.subarray(dataStart, dataEnd), { maxOutputLength: 1 })
        if (inflated.length !== 0) throw new Error('Invalid CRX ZIP directory entry')
      }
      ensureSafeDirChain(realDest, normalized)
      continue
    }

    if (uncompSize > maxFileSize || totalUncompressed + uncompSize > maxTotalSize) {
      throw new Error('CRX archive exceeds size limits')
    }

    const compressed = zip.subarray(dataStart, dataEnd)
    let content: Buffer
    if (method === 0) {
      if (compSize !== uncompSize) throw new Error('Invalid stored CRX ZIP entry size')
      content = compressed
    } else {
      const remaining = Math.min(maxFileSize, maxTotalSize - totalUncompressed)
      try {
        content = inflateRawSync(compressed, { maxOutputLength: remaining })
      } catch {
        throw new Error('CRX archive exceeds size limits or has corrupt deflate stream')
      }
      if (content.length !== uncompSize) throw new Error('CRX ZIP entry uncompressed size mismatch')
    }

    if (crc32(content) >>> 0 !== expectedCrc >>> 0) {
      throw new Error('CRX ZIP entry CRC-32 mismatch')
    }

    totalUncompressed += content.length
    if (totalUncompressed > maxTotalSize) throw new Error('CRX archive exceeds size limits')

    const parentRel = dirname(normalized)
    if (parentRel && parentRel !== '.') ensureSafeDirChain(realDest, parentRel)
    const targetPath = join(realDest, normalized)
    const targetRel = relative(realDest, targetPath)
    if (!targetRel || targetRel.startsWith('..') || isAbsolute(targetRel)) {
      throw new Error('Unsafe ZIP extraction target')
    }
    writeFileSync(targetPath, content, { flag: 'wx', mode: 0o644 })
    if (lower === 'manifest.json') manifestBuf = content
  }

  if (pos !== cdOffset + cdSize) throw new Error('Trailing data in CRX ZIP central directory')
  if (manifestBuf) {
    let parsed: { version?: unknown }
    try {
      parsed = JSON.parse(manifestBuf.toString('utf8').replace(/^\uFEFF/, '')) as { version?: unknown }
    } catch {
      throw new Error('Invalid CRX manifest.json')
    }
    if (parsed.version !== undefined && (typeof parsed.version !== 'string' || !CHROME_VERSION_RE.test(parsed.version))) {
      throw new Error('Unsafe CRX manifest version')
    }
  }
}
