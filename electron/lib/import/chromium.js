// Чтение сохранённых паролей Chromium-браузеров (Chrome, Edge, Яндекс,
// Brave, Vivaldi, Opera).
//
// Пароли лежат в Login Data (SQLite, таблица logins). Значение password_value:
//   • v10/v11 — AES-256-GCM (старые версии — AES-256-CBC);
//   • v20     — app-bound шифрование (Chrome/Edge 127+). Ключ защищён на
//               уровне системы и недоступен обычному приложению, поэтому такие
//               записи не читаются: предлагаем штатный экспорт в CSV.
//
// Ключ для v10 хранится в Local State (os_crypt.encrypted_key), завёрнутый в
// DPAPI текущего пользователя. DPAPI вызывается через .NET (PowerShell) —
// в Node нет встроенного доступа к нему.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')

const LOCAL = process.env['LOCALAPPDATA'] || ''
const APPDATA = process.env['APPDATA'] || ''

const BROWSERS = [
  { id: 'chrome', title: 'Chrome', root: path.join(LOCAL, 'Google', 'Chrome', 'User Data') },
  { id: 'edge', title: 'Edge', root: path.join(LOCAL, 'Microsoft', 'Edge', 'User Data') },
  { id: 'yandex', title: 'Яндекс', root: path.join(LOCAL, 'Yandex', 'YandexBrowser', 'User Data') },
  { id: 'brave', title: 'Brave', root: path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data') },
  { id: 'vivaldi', title: 'Vivaldi', root: path.join(LOCAL, 'Vivaldi', 'User Data') },
  { id: 'opera', title: 'Opera', root: path.join(APPDATA, 'Opera Software', 'Opera Stable'), single: true },
]

function exists(p) {
  try {
    return fs.existsSync(p)
  } catch {
    return false
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// DPAPI-Unprotect для blob. Через .NET: в Node нет доступа к Windows DPAPI.
function dpapiUnprotect(blob) {
  return new Promise((resolve, reject) => {
    const script = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.Security',
      '$b = [Convert]::FromBase64String($env:SV_DPAPI_BLOB)',
      '$o = [System.Security.Cryptography.ProtectedData]::Unprotect($b, $null, "CurrentUser")',
      '[Console]::Out.Write([Convert]::ToBase64String($o))',
    ].join('; ')
    execFile(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        timeout: 20000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, SV_DPAPI_BLOB: blob.toString('base64') },
      },
      (err, stdout) => {
        if (err) return reject(err)
        try {
          resolve(Buffer.from(String(stdout).trim(), 'base64'))
        } catch (e) {
          reject(e)
        }
      },
    )
  })
}

// Ключ AES-256 из Local State браузера.
async function masterKey(root) {
  const ls = readJson(path.join(root, 'Local State'))
  const keyB64 = ls && ls.os_crypt && ls.os_crypt.encrypted_key
  if (!keyB64) throw new Error('В Local State нет ключа шифрования')
  const raw = Buffer.from(String(keyB64), 'base64')
  const prefix = raw.subarray(0, 5).toString('latin1')
  if (prefix !== 'DPAPI') throw new Error('Неизвестный формат ключа: ' + prefix)
  const key = await dpapiUnprotect(raw.subarray(5))
  if (key.length !== 32) throw new Error('Неожиданная длина ключа: ' + key.length)
  return key
}

// Список профилей браузера, в которых есть Login Data.
function profilesOf(browser) {
  if (!exists(browser.root)) return []
  const ls = readJson(path.join(browser.root, 'Local State'))
  const cache = (ls && ls.profile && ls.profile.info_cache) || {}

  const dirs = browser.single
    ? [{ name: path.basename(browser.root), dir: browser.root }]
    : (() => {
        let entries = []
        try {
          entries = fs.readdirSync(browser.root, { withFileTypes: true })
        } catch {
          return []
        }
        return entries
          .filter((d) => d.isDirectory() && (d.name === 'Default' || /^Profile \d+$/.test(d.name)))
          .map((d) => ({ name: d.name, dir: path.join(browser.root, d.name) }))
      })()

  const out = []
  for (const p of dirs) {
    const loginData = path.join(p.dir, 'Login Data')
    if (!exists(loginData)) continue
    const pretty = (cache[p.name] && cache[p.name].name) || ''
    out.push({
      dir: p.dir,
      // «Default» показываем как «Основной»
      name: p.name === 'Default' ? pretty || 'Основной' : pretty || p.name,
      loginData,
    })
  }
  return out
}

// Открыть копию Login Data (браузер может держать файл открытым).
function withLoginDb(loginData, fn) {
  const Database = require('better-sqlite3')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-chr-'))
  try {
    fs.copyFileSync(loginData, path.join(tmp, 'Login Data'))
    const db = new Database(path.join(tmp, 'Login Data'), { readonly: true, fileMustExist: true })
    try {
      return fn(db)
    } finally {
      db.close()
    }
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {
      // уберёт система
    }
  }
}

function rowsOf(db) {
  const cols = db
    .prepare("select name from pragma_table_info('logins')")
    .all()
    .map((r) => r.name)
  const has = (c) => cols.includes(c)
  const fields = ['origin_url', 'username_value', 'password_value', 'signon_realm']
  if (has('blacklisted_by_user')) fields.push('blacklisted_by_user')
  if (has('date_last_used')) fields.push('date_last_used')
  const q = 'select ' + fields.join(', ') + ' from logins where length(password_value) > 0'
  return db.prepare(q).all()
}

// Сводка по профилю: сколько записей и какой схемой они зашифрованы.
function inspect(profile) {
  try {
    return withLoginDb(profile.loginData, (db) => {
      const rows = rowsOf(db)
      let legacy = 0
      let appBound = 0
      let unknown = 0
      for (const r of rows) {
        if (r.blacklisted_by_user) continue
        const p = Buffer.from(r.password_value)
        const pfx = p.subarray(0, 3).toString('latin1')
        if (pfx === 'v10' || pfx === 'v11') legacy++
        else if (pfx === 'v20') appBound++
        else unknown++
      }
      return { legacy, appBound, unknown, total: legacy + appBound + unknown }
    })
  } catch (e) {
    return { legacy: 0, appBound: 0, unknown: 0, total: 0, error: e && e.message ? e.message : String(e) }
  }
}

// v10/v11: AES-256-GCM; старый вариант — AES-256-CBC с IV из пробелов.
function decryptV10(payload, key) {
  if (payload.length > 15 + 16) {
    const nonce = payload.subarray(3, 15)
    const tag = payload.subarray(payload.length - 16)
    const ct = payload.subarray(15, payload.length - 16)
    for (const aad of [null, payload.subarray(0, 3)]) {
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', key, nonce)
        if (aad) d.setAAD(aad)
        d.setAuthTag(tag)
        return Buffer.concat([d.update(ct), d.final()])
      } catch {
        // пробуем следующий вариант
      }
    }
  }
  // совсем старый формат: v10 + CBC, IV = 16 пробелов
  try {
    const d = crypto.createDecipheriv('aes-256-cbc', key, Buffer.alloc(16, 0x20))
    const clear = Buffer.concat([d.update(payload.subarray(3)), d.final()])
    const n = clear[clear.length - 1]
    return n > 0 && n <= 16 ? clear.subarray(0, clear.length - n) : clear
  } catch {
    return null
  }
}

// Chrome 130+ дописывает к паролю SHA256 домена. Если префикс совпал —
// отрезаем; если первые 32 байта явно не текст — тоже считаем префиксом.
function stripDomainHash(buf, hosts) {
  if (!buf || buf.length <= 32) return buf
  const head = buf.subarray(0, 32)
  for (const h of hosts) {
    if (!h) continue
    const digest = crypto.createHash('sha256').update(h).digest()
    if (head.equals(digest)) return buf.subarray(32)
  }
  const printable = [...head].every(
    (b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127) || b >= 0xc0,
  )
  return printable ? buf : buf.subarray(32)
}

function hostOf(url) {
  try {
    const u = new URL(String(url))
    if (!/^https?:$/.test(u.protocol)) return ''
    return u.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

async function read(profile, root) {
  let key
  try {
    key = await masterKey(root)
  } catch (e) {
    return { ok: false, error: 'Не удалось получить ключ шифрования: ' + (e && e.message ? e.message : e) }
  }

  return withLoginDb(profile.loginData, (db) => {
    const items = []
    let skippedAppBound = 0
    let failed = 0
    for (const r of rowsOf(db)) {
      if (r.blacklisted_by_user) continue
      const payload = Buffer.from(r.password_value)
      const pfx = payload.subarray(0, 3).toString('latin1')
      if (pfx === 'v20') {
        skippedAppBound++
        continue
      }
      if (pfx !== 'v10' && pfx !== 'v11') {
        failed++
        continue
      }
      const clear = decryptV10(payload, key)
      if (!clear) {
        failed++
        continue
      }
      const host = hostOf(r.origin_url) || hostOf('https://' + String(r.signon_realm || '').replace(/^https?:\/\//, '')) || ''
      if (!host) {
        failed++
        continue
      }
      const plain = stripDomainHash(clear, [host, r.signon_realm, r.origin_url]).toString('utf8')
      const username = String(r.username_value || '')
      if (!plain && !username) continue
      items.push({
        name: host,
        username,
        password: plain,
        host,
        url: r.origin_url && /^https?:\/\//i.test(r.origin_url) ? r.origin_url : 'https://' + host,
      })
    }
    return { ok: true, items, failed, skippedAppBound }
  })
}

// Все источники: браузер → профили с сохранёнными паролями.
function scan() {
  const out = []
  for (const b of BROWSERS) {
    for (const p of profilesOf(b)) {
      const info = inspect(p)
      if (!info.total && !info.error) continue
      out.push({
        id: `chromium:${b.id}:${path.basename(p.dir)}`,
        kind: 'chromium',
        browser: b.id,
        title: b.title,
        profile: p.name,
        count: info.total,
        legacy: info.legacy,
        appBound: info.appBound,
        supported: info.legacy > 0,
        error: info.error || null,
        root: b.root,
        dir: p.dir,
      })
    }
  }
  return out
}

module.exports = { scan, read, hostOf }