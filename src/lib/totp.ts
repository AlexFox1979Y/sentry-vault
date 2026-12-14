// TOTP (RFC 6238) на WebCrypto — чистый JS, без зависимостей.
// Base32-декодирование секрета и HMAC-SHA1.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Decode(input: string): Uint8Array {
  const clean = input.replace(/[\s=-]/gi, '').toUpperCase()
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx < 0) continue
    buffer = (buffer << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((buffer >> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

let cachedKey: CryptoKey | null = null
let cachedSecret = ''
let cachedCounter = -1

async function getKey(secret: string): Promise<CryptoKey> {
  if (cachedKey && cachedSecret === secret) return cachedKey
  cachedSecret = secret
  cachedCounter = -1
  const raw = base32Decode(secret)
  cachedKey = await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  return cachedKey
}

export interface TotpResult {
  code: string
  remaining: number
  period: number
}

export async function totp(secret: string, period = 30, offsetSec = 0): Promise<TotpResult> {
  const epoch = Math.floor(Date.now() / 1000) + offsetSec
  const counter = Math.floor(epoch / period)
  const remaining = period - (epoch % period)
  const key = await getKey(secret)
  const buf = new ArrayBuffer(8)
  const dv = new DataView(buf)
  dv.setUint32(0, Math.floor(counter / 0x100000000))
  dv.setUint32(4, counter >>> 0)
  const sig = await crypto.subtle.sign('HMAC', key, buf)
  const h = new Uint8Array(sig)
  const off = h[h.length - 1] & 0x0f
  const bin =
    ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff)
  const code = (bin % 1000000).toString().padStart(6, '0')
  return { code, remaining, period }
}
