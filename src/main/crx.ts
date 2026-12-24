import { createHash, createPublicKey, verify } from 'node:crypto'

/** SHA-256 of the key the Chrome Web Store signs every extension with (kPublisherKeyHash in Chromium's crx_verifier.cc). */
export const STORE_KEY_HASH = '61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf'

const SIGNATURE_CONTEXT = Buffer.from('CRX3 SignedData\0')
/** Zip markers. Inside the header they could make an unzipper read other files than the signed ones. */
const ZIP_ENDS = ['504b0506', '504b0607', '504b0606'].map(hex => Buffer.from(hex, 'hex'))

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
