// Чтение сохранённых паролей Firefox.
//
// Firefox держит их в профиле: logins.json (сами записи) и key4.db (ключ).
// Ключ зашифрован мастер-паролем Firefox; если он не задан, пароль пустой и
// расшифровка идёт сразу. Всё делается локально, в main-процессе: открытый
// текст не покидает его (в renderer уходят только имена и логины).
//
// Формат: NSS key4.db. metadata.item2 — проверка пароля (PBES2/PBKDF2-SHA256
// + AES-256-CBC), nssPrivate.a11 — сам ключ, тоже PBES2. Записи в logins.json
// зашифрованы 3DES-CBC (старые профили) или AES-256-CBC (новые).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const der = require('./der')

const APPDATA = process.env['APPDATA'] || ''
const FIREFOX_PROFILES = path.join(APPDATA, 'Mozilla', 'Firefox', 'Profiles')

const OID_PBES2 = '2a864886f70d01050d'
const OID_PBKDF2 = '2a864886f70d01050c'
const OID_AES256_CBC = '60864801650304012a'
const OID_3DES_CBC = '2a864886f70d0307'
const OID_PBE_3DES = '2a864886f70d010c050103'
const CKA_ID = 'f8000000000000000000000000000001'

// Профили Firefox, в которых вообще есть файлы паролей.
function profiles() {
  let dirs = []
  try {
    dirs = fs.readdirSync(FIREFOX_PROFILES, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const d of dirs) {
    if (!d.isDirectory()) continue
    const dir = path.join(FIREFOX_PROFILES, d.name)
    const has = (f) => {
      try {
        return fs.existsSync(path.join(dir, f))
      } catch {
        return false
      }
    }
    if (!has('logins.json') && !has('key4.db')) continue
    out.push({ dir, name: d.name })
  }
  return out
}

// Сколько записей лежит в logins.json (без расшифровки — для списка источников).
function countLogins(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'logins.json'), 'utf8'))
    const list = Array.isArray(j.logins) ? j.logins : []
    return list.filter((l) => l && l.encryptedPassword).length
  } catch {
    return 0
  }
}

// --- Криптография NSS -------------------------------------------------------

// PBE с 3DES (старый key3.db-совместимый ключ)
function moz3des(globalSalt, masterPw, entrySalt, encrypted) {
  const hp = crypto.createHash('sha1').update(Buffer.concat([globalSalt, masterPw])).digest()
  const pes = Buffer.alloc(20)
  Buffer.from(entrySalt).copy(pes, 0, 0, Math.min(20, entrySalt.length))
  const chp = crypto.createHash('sha1').update(Buffer.concat([hp, entrySalt])).digest()
  const k1 = crypto.createHmac('sha1', chp).update(Buffer.concat([pes, entrySalt])).digest()
  const tk = crypto.createHmac('sha1', chp).update(pes).digest()
  const k2 = crypto.createHmac('sha1', chp).update(Buffer.concat([tk, entrySalt])).digest()
  const k = Buffer.concat([k1, k2])
  const d = crypto.createDecipheriv('des-ede3-cbc', k.subarray(0, 24), k.subarray(k.length - 8))
  return Buffer.concat([d.update(encrypted), d.final()])
}

function unpad(buf, block) {
  if (!buf || buf.length === 0) return buf
  const n = buf[buf.length - 1]
  if (n > 0 && n <= block && n <= buf.length) return buf.subarray(0, buf.length - n)
  return buf
}

// Расшифровать PBES2/PBE-обёртку NSS. Возвращает «сырой» открытый текст
// (с PKCS#7-дополнением): длина важна для определения типа ключа.
function decryptPBE(node, globalSalt, masterPw) {
  const seq = node.children
  if (!seq || seq.length < 2) throw new Error('PBE: неверная структура')
  const algo = seq[0].children
  const cipherText = seq[1].value
  const algoOid = der.oid(algo[0])

  if (algoOid === OID_PBE_3DES) {
    const entrySalt = algo[1].children[0].value
    return moz3des(globalSalt, masterPw, entrySalt, cipherText)
  }
  if (algoOid !== OID_PBES2) throw new Error('PBE: неизвестный алгоритм ' + algoOid)

  // PBES2: PBKDF2-HMAC-SHA256 + AES-256-CBC
  const params = algo[1].children
  const kdf = params[0].children
  if (der.oid(kdf[0]) !== OID_PBKDF2) throw new Error('PBE: ожидался PBKDF2')
  const kdfParams = kdf[1].children
  const entrySalt = kdfParams[0].value
  const iterations = der.integer(kdfParams[1])
  const keyLength = der.integer(kdfParams[2])
  const enc = params[1].children
  if (der.oid(enc[0]) !== OID_AES256_CBC) throw new Error('PBE: ожидался AES-256-CBC')
  const iv = Buffer.concat([Buffer.from([0x04, 0x0e]), enc[1].value])

  // NSS: PBKDF2 берёт не сам пароль, а SHA1(globalSalt + пароль)
  const seed = crypto.createHash('sha1').update(Buffer.concat([globalSalt, masterPw])).digest()
  const key = crypto.pbkdf2Sync(seed, entrySalt, iterations, keyLength, 'sha256')
  const d = crypto.createDecipheriv('aes-256-cbc', key, iv)
  return Buffer.concat([d.update(cipherText), d.final()])
}

// Достать ключ из key4.db. Возвращает { key, kind } или бросает 'need-password'.
function readKey(dbPath, masterPw) {
  // better-sqlite3 грузим лениво: модуль нужен и вне Electron (тесты)
  const Database = require('better-sqlite3')
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    const meta = db.prepare("select item1, item2 from metadata where id = 'password'").get()
    if (!meta || !meta.item1 || !meta.item2) throw new Error('key4.db: нет проверки пароля')
    const globalSalt = Buffer.from(meta.item1)

    const check = der.read(Buffer.from(meta.item2))
    const clear = decryptPBE(check, globalSalt, masterPw)
    if (unpad(clear, 16).toString('latin1') !== 'password-check') {
      const err = new Error('Неверный мастер-пароль Firefox')
      err.code = 'need-password'
      throw err
    }

    // Ключ лежит в nssPrivate.a11; у нужной строки a102 совпадает с CKA_ID.
    const rows = db.prepare('select a11, a102 from nssPrivate').all()
    let raw = null
    for (const row of rows) {
      if (!row.a11) continue
      if (row.a102 && Buffer.from(row.a102).toString('hex') !== CKA_ID) continue
      try {
        raw = decryptPBE(der.read(Buffer.from(row.a11)), globalSalt, masterPw)
        break
      } catch {
        // строка не подошла — пробуем следующую
      }
    }
    if (!raw) throw new Error('key4.db: ключ не найден')

    // Младшие версии NSS хранят 24-байтный ключ 3DES, новые — 32-байтный AES.
    const material = unpad(raw, 16)
    if (material.length === 24) return { key: Buffer.from(material), kind: '3des' }
    if (material.length === 32) return { key: Buffer.from(material), kind: 'aes' }
    throw new Error('key4.db: неожиданная длина ключа ' + material.length)
  } finally {
    db.close()
  }
}

// Поле logins.json: base64(DER{ keyId, {OID, iv}, ciphertext })
function decryptField(node, key) {
  const [, algSeq, data] = node.children
  const algOid = der.oid(algSeq.children[0])
  const iv = algSeq.children[1].value
  const is3des = algOid === OID_3DES_CBC
  const isAes = algOid === OID_AES256_CBC
  if (!is3des && !isAes) throw new Error('logins.json: неизвестный шифр ' + algOid)
  const name = is3des ? 'des-ede3-cbc' : 'aes-256-cbc'
  const d = crypto.createDecipheriv(name, is3des ? key.subarray(0, 24) : key.subarray(0, 32), iv)
  const clear = Buffer.concat([d.update(data.value), d.final()])
  return unpad(clear, is3des ? 8 : 16).toString('utf8')
}

// --- Публичный API ---------------------------------------------------------

function prettyHost(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  try {
    const u = new URL(s)
    if (!/^https?:$/.test(u.protocol)) return ''
    return u.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return s
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split(':')[0]
  }
}

// Прочитать все записи профиля. masterPw — мастер-пароль Firefox ('' если не задан).
function read(dir, masterPw = '') {
  const loginsPath = path.join(dir, 'logins.json')
  const keyPath = path.join(dir, 'key4.db')
  if (!fs.existsSync(loginsPath)) return { ok: false, error: 'В профиле нет файла logins.json' }
  if (!fs.existsSync(keyPath)) return { ok: false, error: 'В профиле нет файла key4.db' }

  // Firefox может держать базу открытой — работаем с копией
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-ff-'))
  try {
    for (const f of ['key4.db', 'key4.db-wal', 'key4.db-shm']) {
      try {
        fs.copyFileSync(path.join(dir, f), path.join(tmp, f))
      } catch {
        // файла может не быть
      }
    }
    let keyInfo
    try {
      keyInfo = readKey(path.join(tmp, 'key4.db'), Buffer.from(masterPw, 'utf8'))
    } catch (e) {
      if (e && e.code === 'need-password') return { ok: false, needPassword: true, error: e.message }
      return { ok: false, error: e && e.message ? e.message : String(e) }
    }

    let json
    try {
      json = JSON.parse(fs.readFileSync(loginsPath, 'utf8'))
    } catch (e) {
      return { ok: false, error: 'Не удалось прочитать logins.json: ' + (e && e.message ? e.message : e) }
    }

    const items = []
    let skipped = 0
    for (const row of Array.isArray(json.logins) ? json.logins : []) {
      if (!row || !row.encryptedPassword || !row.encryptedUsername) continue
      if (row.encType != null && Number(row.encType) !== 1) {
        skipped++
        continue
      }
      let username = ''
      let password = ''
      try {
        username = decryptField(der.read(Buffer.from(row.encryptedUsername, 'base64')), keyInfo.key)
        password = decryptField(der.read(Buffer.from(row.encryptedPassword, 'base64')), keyInfo.key)
      } catch {
        skipped++
        continue
      }
      if (!password && !username) continue
      const host = prettyHost(row.hostname)
      if (!host) {
        skipped++
        continue
      }
      items.push({
        name: host,
        username,
        password,
        host,
        url: row.hostname && /^https?:\/\//i.test(row.hostname) ? row.hostname : 'https://' + host,
      })
    }
    for (const it of items) {
      if (!it.username) it.name = it.host
    }
    return { ok: true, items, total: items.length, skipped }
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {
      // временную папку уберёт система
    }
  }
}

module.exports = { profiles, countLogins, read }