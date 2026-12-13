import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'

const header = Buffer.from('Cooper Vault v1\n')
function derive(passphrase: string, salt: Buffer): Promise<Buffer> {
  if (passphrase.length < 14) throw new Error('Use at least 14 characters')
  return new Promise((resolve, reject) => {
    scrypt(passphrase, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 ** 2 }, (error, key) =>
      error ? reject(error) : resolve(key)
    )
  })
}

export async function sealBackup(data: string, passphrase: string): Promise<Buffer> {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = await derive(passphrase, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(header)
    const ciphertext = Buffer.concat([cipher.update(data, 'utf8'), cipher.final()])
    return Buffer.concat([header, salt, iv, cipher.getAuthTag(), ciphertext])
  } finally {
    key.fill(0)
  }
}

export async function openBackup(file: Buffer, passphrase: string): Promise<string> {
  const body = file.subarray(header.length)
  if (!file.subarray(0, header.length).equals(header) || body.length <= 44) throw new Error('Invalid backup')
  const key = await derive(passphrase, body.subarray(0, 16))
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, body.subarray(16, 28))
    decipher.setAAD(header)
    decipher.setAuthTag(body.subarray(28, 44))
    return Buffer.concat([decipher.update(body.subarray(44)), decipher.final()]).toString('utf8')
  } finally {
    key.fill(0)
  }
}
