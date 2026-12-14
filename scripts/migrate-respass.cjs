// Миграция паролей из infobase.ResPass (старый Delphi Helper) в Sentry Vault.
//
// Запуск (из корня проекта, через Electron — нужен доступ к vault/items):
//   $env:SV_MASTER="ваш мастер-пароль"
//   npx electron scripts/migrate-respass.cjs
//
// Что делает:
//   1. Подключается к активному хранилищу Sentry Vault (режим из settings.json).
//   2. Разблокирует vault мастер-паролем (ключ никуда не пишется).
//   3. Читает infobase.ResPass (latin1 = сырые байты, как в исходной Delphi-программе).
//   4. UUE-декодирует rspass (Indy TIdDecoderUUE) и перекодирует CP1251 -> UTF-8.
//   5. Создаёт зашифрованные записи в sv_items (res->url/имя, login->username,
//      commen->notes). Нечитаемые/пустые пропускает и показывает в отчёте.
//   6. При режиме sync запускает синхронизацию в MySQL.
//
// Результат: migration-respass-report.json в профиле приложения.
const { app } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

app.commandLine.appendSwitch('no-sandbox')
app.disableHardwareAcceleration()

// Профиль установленного приложения (где лежат settings.json и vault.sqlite3).
const userData = process.env.SV_USERDATA || path.join(app.getPath('appData'), 'Sentry Vault')
app.setPath('userData', userData)

const settings = require('../electron/lib/settings')
const db = require('../electron/lib/db')
const vault = require('../electron/lib/vault')
const itemsModel = require('../electron/lib/items')
const sync = require('../electron/lib/sync')
const uue = require('../electron/lib/uue')

const master = process.env.SV_MASTER || process.argv.find((a) => a.startsWith('--master='))?.slice(9)
const dryRun = process.env.SV_DRYRUN === '1'

if (!master && !dryRun) {
  console.error('Укажите мастер-пароль: $env:SV_MASTER="..." или --master=...')
  console.error('(dry-run без записи: $env:SV_DRYRUN="1" — мастер-пароль не нужен)')
  process.exit(2)
}

const cp1251 = new TextDecoder('windows-1251')
function fromCp1251(str) {
  if (str == null) return ''
  return cp1251.decode(Buffer.from(str, 'latin1'))
}

function hostnameOf(res) {
  if (!res) return ''
  try {
    if (/^https?:\/\//i.test(res)) return new URL(res).hostname
  } catch {
    /* не URL */
  }
  return res.trim()
}

function newId() {
  return `i-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isReadablePassword(plain) {
  if (!plain || plain.length === 0) return false
  if (plain.includes('\u0000')) return false
  for (const ch of plain) {
    const o = ch.codePointAt(0)
    const ok = o === 9 || o === 10 || o === 13 || (o >= 32 && o < 127) || (o >= 0x400 && o <= 0x4ff)
    if (!ok) return false
  }
  return true
}

app.whenReady().then(async () => {
  const report = {
    startedAt: new Date().toISOString(),
    userData,
    imported: [],
    skipped: [],
  }
  try {
    const s = settings.read()
    console.log('Хранилище:', s.db.mode, '| хост:', s.db.host, '| профиль:', userData)

    // 1. активный бэкенд (sync -> локальный SQLite, MySQL подключает движок синхронизации)
    await db.connect(s.db)
    const mode = db.mode()
    if (mode === 'sync') sync.configure('sync', s.db)

    // 2. разблокировка vault (в dry-run не требуется)
    if (!dryRun) {
      const meta = await db.loadMeta()
      if (!meta.master) throw new Error('Нет мастер-записи — хранилище не инициализировано')
      const rec = JSON.parse(meta.master)
      const unlocked = await vault.unlock(master, rec)
      if (!unlocked) throw new Error('Неверный мастер-пароль')
      console.log('Vault разблокирован\n')
    } else {
      console.log('DRY-RUN: без разблокировки vault и без записи в базу\n')
    }

    // 3. чтение infobase.ResPass (latin1 = сырые байты, как в исходнике)
    const mysql = require('mysql2/promise')
    const inf = await mysql.createConnection({
      host: s.db.host,
      port: s.db.port || 3306,
      user: s.db.user,
      password: s.db.password,
      database: 'infobase',
      connectTimeout: 8000,
      charset: 'latin1',
    })
    const [rows] = await inf.query('SELECT id, res, login, rspass, commen FROM ResPass ORDER BY id')
    console.log('Записей в ResPass:', rows.length, '\n')

    // 4. миграция
    for (const r of rows) {
      const res = fromCp1251(r.res)
      const login = fromCp1251(r.login)
      const notes = fromCp1251(r.commen)
      const raw = (r.rspass || '').trim()

      let password = null
      let reason = null
      if (!raw) {
        reason = 'пустой пароль'
      } else {
        const bytes = uue.decode(raw)
        const plain = bytes ? cp1251.decode(bytes) : ''
        if (isReadablePassword(plain)) password = plain
        else reason = 'не UUE / повреждён: ' + JSON.stringify(plain.slice(0, 24))
      }

      if (password == null) {
        report.skipped.push({ id: r.id, res, reason })
        console.log(`  [skip] id=${r.id} ${JSON.stringify(res)} — ${reason}`)
        continue
      }

      const name = (hostnameOf(res) || res || 'Без имени').slice(0, 255)

      if (dryRun) {
        report.imported.push({ id: r.id, res, login, password, name })
        console.log(`  [dry] id=${r.id} ${JSON.stringify(name)} / ${JSON.stringify(login)} -> ${JSON.stringify(password)}`)
        continue
      }

      const row = itemsModel.encryptRecord(
        newId(),
        { name, tags: [], favorite: 0, deleted: 0 },
        { username: login, password, url: res, notes },
      )
      const createdId = await db.createItem(row)
      report.imported.push({ id: r.id, res, login, createdId })
      console.log(`  [ok] id=${r.id} ${JSON.stringify(name)} / ${JSON.stringify(login)}`)
    }

    // 5. синхронизация в MySQL (только режим sync, не в dry-run)
    if (mode === 'sync' && !dryRun) {
      sync.markDirty()
      const sr = await sync.syncNow()
      console.log('\nСинхронизация:', JSON.stringify(sr))
    }

    console.log('\n=== ИТОГ ===')
    console.log('Импортировано:', report.imported.length)
    console.log('Пропущено:', report.skipped.length)

    report.finishedAt = new Date().toISOString()
    const outPath = path.join(userData, 'migration-respass-report.json')
    if (!dryRun) {
      fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8')
      console.log('Отчёт:', outPath)
    } else {
      console.log('DRY-RUN: отчёт не сохранялся (без записи)')
    }

    await inf.end().catch(() => {})
    app.exit(0)
  } catch (e) {
    console.error('ОШИБКА:', e && e.message ? e.message : e)
    app.exit(1)
  }
})
