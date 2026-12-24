import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readSignedCrx } from './crx'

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
