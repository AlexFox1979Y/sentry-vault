// TOTP (RFC 6238) на Node-криптографии.
//
// Зачем отдельный файл: коды 2FA нужны локальному мосту (bridge.js), а он
// работает в главном процессе и не имеет доступа к WebCrypto-версии из
// src/lib/totp.ts. Алгоритм тот же, чтобы код в приложении и в браузере
// совпадал до секунды.
//
// Поддерживается Base32-секрет и otpauth://-ссылка (параметры secret,
// digits, period, algorithm).
'use strict'

const crypto = require('node:crypto')

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const ALGS = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' }

// otpauth://totp/Example:user?secret=JBSW...&digits=6&period=30
function parse(input) {
  const raw = String(input == null ? '' : input).trim()
  const out = { secret: raw, digits: 6, period: 30, algorithm: 'sha1' }
  if (!/^otpauth:\/\//i.test(raw)) return out
  try {
    const url = new URL(raw)
    const secret = url.searchParams.get('secret') || ''
    const digits = Number(url.searchParams.get('digits')) || 6
    const period = Number(url.searchParams.get('period')) || 30
    const algorithm = String(url.searchParams.get('algorithm') || 'SHA1').toUpperCase()
    return {
      secret,
      digits: digits >= 4 && digits <= 10 ? digits : 6,
      period: period >= 5 && period <= 120 ? period : 30,
      algorithm: ALGS[algorithm] || 'sha1',
    }
  } catch {
    return out
  }
}

function base32Decode(input) {
  const clean = String(input || '')
    .replace(/[\s-]/g, '')
    .replace(/=+$/, '')
    .toUpperCase()
  if (!clean) return null
  let bits = 0
  let value = 0
  const out = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx < 0) return null
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return out.length ? Buffer.from(out) : null
}

function hotp(key, counter, digits, algorithm) {
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0)
  buf.writeUInt32BE(counter % 0x100000000, 4)
  const mac = crypto.createHmac(algorithm, key).update(buf).digest()
  const off = mac[mac.length - 1] & 0x0f
  const bin =
    ((mac[off] & 0x7f) << 24) |
    ((mac[off + 1] & 0xff) << 16) |
    ((mac[off + 2] & 0xff) << 8) |
    (mac[off + 3] & 0xff)
  return String(bin % 10 ** digits).padStart(digits, '0')
}

function isValid(input) {
  return !!base32Decode(parse(input).secret)
}

// Возвращает текущий код и сколько секунд он ещё живёт.
function code(input, nowMs) {
  const p = parse(input)
  const key = base32Decode(p.secret)
  if (!key) return null
  const now = Number(nowMs) || Date.now()
  const step = Math.floor(now / 1000 / p.period)
  const value = hotp(key, step, p.digits, p.algorithm)
  const elapsed = (now / 1000) % p.period
  return {
    code: value,
    digits: p.digits,
    period: p.period,
    remaining: Math.max(1, Math.ceil(p.period - elapsed)),
  }
}

module.exports = { code, isValid, parse, base32Decode }