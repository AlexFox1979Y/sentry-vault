// Криптоядро: выведение ключа из мастер-пароля (scrypt) + AES-256-GCM.
// Весь секретный материал живёт ТОЛЬКО в этом модуле (main-процесс) и зануляется при блокировке.
const crypto = require('node:crypto')

const USERDATA_VERSION = 'v1'

let vaultKey = null // Buffer(32) — ключ шифрования; null = заблокировано
let keySalt = null

const ENVELOPE = { format: 'aes-256-gcm', v: USERDATA_VERSION }

function isUnlocked() {
  return vaultKey != null
}

function lock() {
  if (vaultKey) vaultKey.fill(0)
  vaultKey = null
  keySalt = null
}

// scrypt → 32-байтовый ключ + sha256-верификатор
async function derive(masterPassword, saltHex, options) {
  const salt = Buffer.from(saltHex, 'hex')
  const N = (options && options.N) || 32768
  const r = (options && options.r) || 8
  const p = (options && options.p) || 1
  const dklen = 32
  const keyBuf = await new Promise((resolve, reject) =>
    crypto.scrypt(masterPassword, salt, dklen, { N, r, p, maxmem: 256 * 1024 * 1024 }, (err, dk) =>
      err ? reject(err) : resolve(dk),
    ),
  )
  const verifier = crypto.createHash('sha256').update(keyBuf).digest('hex')
  return { key: keyBuf, verifier, params: { N, r, p } }
}

async function initialize(masterPassword) {
  const salt = crypto.randomBytes(16)
  const { key, verifier, params } = await derive(masterPassword, salt.toString('hex'))
  vaultKey = key
  keySalt = salt
  return {
    salt: salt.toString('hex'),
    verifier,
    params,
    version: USERDATA_VERSION,
    created: new Date().toISOString(),
  }
}

async function unlock(masterPassword, metaRecord) {
  const { key, verifier } = await derive(masterPassword, metaRecord.salt, metaRecord.params)
  const ok = verifier === metaRecord.verifier
  if (ok) {
    vaultKey = key
    keySalt = Buffer.from(metaRecord.salt, 'hex')
  } else {
    key.fill(0)
  }
  return ok
}

function saltHex() {
  return keySalt ? keySalt.toString('hex') : null
}

// --- Шифрование полей ---
// Выход: { format, v, iv, ct, tag } — всё base64; aad (необязательный) связывает с контекстом
function encrypt(plainText, aad) {
  if (vaultKey == null) throw new Error('LOCKED')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, iv)
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ct = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    format: ENVELOPE.format,
    v: ENVELOPE.v,
    iv: iv.toString('base64'),
    ct: ct.toString('base64'),
    tag: tag.toString('base64'),
  }
}

function decrypt(envelope, aad) {
  if (vaultKey == null) throw new Error('LOCKED')
  const iv = Buffer.from(envelope.iv, 'base64')
  const ct = Buffer.from(envelope.ct, 'base64')
  const tag = Buffer.from(envelope.tag, 'base64')
  const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, iv)
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
}

module.exports = {
  isUnlocked,
  lock,
  derive,
  initialize,
  unlock,
  saltHex,
  encrypt,
  decrypt,
  ENVELOPE,
}
