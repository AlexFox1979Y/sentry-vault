// Оркестрация: соединение с БД + состояние сессии + операции записей.
// Секретный ключ живёт в vault.js и не покидает main-процесс.
const { app } = require('electron')
const db = require('./db')
const vault = require('./vault')
const settings = require('./settings')
const itemsModel = require('./items')
const totp = require('./totp')
const sync = require('./sync')

let connected = false
let metaPresent = false
let bootError = null
let lastActivity = 0
let autoLockTimer = null
let failedAttempts = 0
let lockUntil = 0
const MAX_ATTEMPTS = 5

// инжектируется из main.cjs, чтобы избежать циклического require
let notify = () => {}
function setNotifier(fn) {
  notify = fn
}

function bumpActivity() {
  lastActivity = Date.now()
}

async function bootConnect() {
  const s = settings.read()
  return connect(s.db)
}

async function connect(config) {
  try {
    // Если пароль не передан (поле «оставьте пустым, если совпадает» оставлено пустым),
    // подхватываем прежний сохранённый пароль, чтобы не затереть его пустой строкой.
    if (!config.password) {
      const prev = settings.read().db
      if (prev.password) config = { ...config, password: prev.password }
    }
    // сначала закрываем старое соединение, если меняли источник
    if (connected) {
      await db.disconnect()
      connected = false
    }
    const r = await db.connect(config)
    connected = !!r && r.ok !== false
    bootError = null
    const mode = db.mode() || config.mode
    sync.configure(mode, config)
    if (mode === 'sync') {
      // если локально нет мастер-записи, пробуем подтянуть её из MySQL
      await sync.pullMetaIfNeeded()
    }
    const meta = await db.loadMeta()
    const masterRaw = meta.master
    metaPresent = !!masterRaw
    settings.save({ db: { ...config, mode } })
    if (mode === 'sync') sync.kick()
    return { ok: true, mode, firstRun: !metaPresent }
  } catch (err) {
    connected = false
    bootError = err && err.message ? err.message : String(err)
    return { ok: false, error: bootError }
  }
}

// Полный разрыв с базой (смена профиля, стирание локальных данных):
// забываем и режим, и наличие мастер-записи, чтобы UI вернулся к настройке.
async function disconnect() {
  try {
    await db.disconnect()
  } catch {}
  try {
    sync.configure(null, null)
  } catch {}
  connected = false
  metaPresent = false
  bootError = null
}

async function getState() {
  const s = settings.read()
  return {
    ready: connected,
    metaPresent,
    locked: !vault.isUnlocked(),
    firstRun: connected && !metaPresent,
    dbMode: connected ? db.mode() : null,
    error: bootError,
    settings: s.app,
    hasDbConfig: settingsHasDbConfig(),
    sync: sync.status(),
    db: {
      mode: s.db.mode || 'sqlite',
      host: s.db.host || '',
      port: s.db.port || 3306,
      user: s.db.user || '',
      database: s.db.database || '',
      ssl: !!s.db.ssl,
      hasPassword: !!s.db.password,
    },
  }
}

function settingsHasDbConfig() {
  const s = settings.read()
  return !!(s.db.host && s.db.user && s.db.database)
}

// --- Сессия ---
function scheduleAutoLock() {
  clearTimeout(autoLockTimer)
  const min = settings.read().app.timeoutMin
  if (!min || min <= 0) return
  const rest = Math.max(0, min * 60 * 1000 - (Date.now() - lastActivity))
  autoLockTimer = setTimeout(lockSession, rest + 500)
}

function lockSession() {
  if (!vault.isUnlocked()) return
  vault.lock()
  clearTimeout(autoLockTimer)
  failedAttempts = 0
  lockUntil = 0
  notify('session:locked')
}

async function unlockWith(master) {
  if (lockUntil > Date.now()) {
    const wait = Math.ceil((lockUntil - Date.now()) / 1000)
    return { ok: false, lockedOut: true, wait }
  }
  const meta = await db.loadMeta()
  const masterRaw = meta.master
  const rec = masterRaw ? (typeof masterRaw === 'string' ? JSON.parse(masterRaw) : masterRaw) : null
  if (!rec) return { ok: false, firstRun: true }
  const ok = await vault.unlock(master, rec)
  if (ok) {
    failedAttempts = 0
    bumpActivity()
    scheduleAutoLock()
    return { ok: true }
  }
  failedAttempts += 1
  if (failedAttempts >= MAX_ATTEMPTS) {
    lockUntil = Date.now() + Math.min(30000 * Math.pow(2, failedAttempts - MAX_ATTEMPTS), 600000)
    failedAttempts = 0
  }
  return { ok: false, message: 'Неверный мастер-пароль', left: MAX_ATTEMPTS - failedAttempts, wait: 0 }
}

async function initializeVault(master) {
  const rec = await vault.initialize(master)
  await db.saveMeta('master', JSON.stringify(rec))
  metaPresent = true
  bumpActivity()
  sync.markDirty()
  scheduleAutoLock()
  return { ok: true }
}

async function changeMaster(current, next) {
  // требуется, чтобы vault был разблокирован и current совпадал с текущим паролем
  const meta = await db.loadMeta()
  const masterRaw = meta.master
  const rec = typeof masterRaw === 'string' ? JSON.parse(masterRaw) : masterRaw
  const ok = await vault.unlock(current, rec)
  if (!ok) return { ok: false, message: 'Текущий мастер-пароль неверен' }
  // собрать все открытые тексты
  const rows = await db.listItems({ includeDeleted: true })
  const plain = rows
    .filter((r) => r.data)
    .map((r) => ({ row: r, record: itemsModel.decryptRow(r) }))
  // новый ключ
  const newRec = await vault.initialize(next)
  await db.saveMeta('master', JSON.stringify(newRec))
  // перешифровать всё новым ключом
  for (const { row, record } of plain) {
    const enc = itemsModel.encryptRecord(row.id, record, {
      username: record.username,
      password: record.password,
      email: record.email,
      apiKey: record.apiKey,
      url: record.url,
      notes: record.notes,
      totpSecret: record.totpSecret,
      customFields: record.customFields,
      passwordHistory: record.passwordHistory,
      created_at: record.created_at,
      updated_at: record.updated_at,
    })
    await db.updateItem(row.id, enc)
  }
  sync.markDirty()
  return { ok: true }
}

// --- Записи ---
function requireUnlocked() {
  if (!vault.isUnlocked()) throw new Error('Хранилище заблокировано')
}

async function listItems(includeDeleted) {
  requireUnlocked()
  const rows = await db.listItems({ includeDeleted: !!includeDeleted })
  return rows.map((r) => {
    const c = itemsModel.forList(r)
    return {
      id: c.id,
      name: c.name,
      username: c.username,
      url: c.url,
      tags: c.tags || [],
      favorite: !!c.favorite,
      updatedAt: r.updated_at || null,
      createdAt: r.created_at || null,
    }
  })
}

async function getItem(id) {
  requireUnlocked()
  const row = await db.getItem(id)
  const c = itemsModel.forDetail(row)
  if (!c) return null
  return {
    ...c,
    customFields: c.customFields || [],
    passwordHistory: c.passwordHistory || [],
    tags: c.tags || [],
    favorite: !!c.favorite,
    updatedAt: row.updated_at || null,
    createdAt: row.created_at || null,
  }
}

async function createItem(payload) {
  requireUnlocked()
  const id = `i-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const now = new Date().toISOString()
  const row = itemsModel.encryptRecord(id, payload, {
    username: payload.username,
    password: payload.password,
    email: payload.email,
    apiKey: payload.apiKey,
    url: payload.url,
    notes: payload.notes,
    totpSecret: payload.totpSecret,
    customFields: payload.customFields || [],
    passwordHistory: [],
  })
  row.created_at = now
  row.updated_at = now
  const createdId = await db.createItem(row)
  bumpActivity()
  sync.markDirty()
  const detail = itemsModel.forDetail({ ...row, id: createdId })
  return {
    id: createdId,
    item: { ...detail, updatedAt: row.updated_at, createdAt: row.created_at },
  }
}

async function updateItem(id, payload) {
  requireUnlocked()
  const existing = await db.getItem(id)
  if (!existing) throw new Error('Запись не найдена')
  let history = existing.data ? itemsModel.decryptRow(existing).passwordHistory : []
  const newPw = payload.password == null ? '' : String(payload.password)
  const oldPw = existing.data ? itemsModel.decryptRow(existing).password : ''
  if (newPw && oldPw && newPw !== oldPw) {
    history = history || []
    history = [{ password: oldPw, at: existing.updated_at || new Date().toISOString() }, ...history].slice(0, 10)
  }
  const now = new Date().toISOString()
  const row = itemsModel.encryptRecord(
    id,
    { name: payload.name, tags: payload.tags, favorite: payload.favorite },
    {
      username: payload.username,
      password: payload.password,
      email: payload.email,
      apiKey: payload.apiKey,
      url: payload.url,
      notes: payload.notes,
      totpSecret: payload.totpSecret,
      customFields: payload.customFields || [],
      passwordHistory: history,
    },
  )
  row.created_at = existing.created_at
  row.updated_at = now
  await db.updateItem(id, { ...row, created_at: existing.created_at, updated_at: now })
  bumpActivity()
  sync.markDirty()
  const detail = itemsModel.forDetail({ ...row, created_at: existing.created_at, updated_at: now })
  return { id, item: { ...detail, updatedAt: now, createdAt: existing.created_at } }
}

async function toggleFavorite(id) {
  requireUnlocked()
  const row = await db.getItem(id)
  if (!row) return { ok: false, message: 'Запись не найдена' }
  await db.touch(id, !row.favorite, row.deleted)
  bumpActivity()
  sync.markDirty()
  return { ok: true, favorite: !row.favorite }
}

async function trashItem(id) {
  requireUnlocked()
  await db.touch(id, false, true)
  bumpActivity()
  sync.markDirty()
  return { ok: true }
}

// Записям без тегов проставить общий тег (по умолчанию «без тега»).
// Теги — открытая колонка, секреты не перешифровываются: копируем строку и
// меняем только tags/updated_at, чтобы последняя запись не проиграла в sync.
async function fillEmptyTags(tag) {
  requireUnlocked()
  const label = String(tag == null ? '' : tag).trim() || 'без тега'
  const rows = await db.listItems({ includeDeleted: false })
  const targets = rows.filter((r) => !Array.isArray(r.tags) || r.tags.length === 0)
  if (!targets.length) return { ok: true, updated: 0, total: 0, tag: label }

  const now = new Date().toISOString()
  let updated = 0
  for (const r of targets) {
    try {
      await db.updateItem(r.id, { ...r, tags: [label], updated_at: now })
      updated++
    } catch {
      // одну запись не удалось обновить — остальные всё равно обработаем
    }
  }
  if (updated) {
    bumpActivity()
    sync.markDirty()
  }
  return { ok: true, updated, total: targets.length, tag: label }
}

async function restoreItem(id) {
  requireUnlocked()
  const row = await db.getItem(id)
  await db.touch(id, row.favorite || false, false)
  bumpActivity()
  sync.markDirty()
  return { ok: true }
}

async function purgeItem(id) {
  requireUnlocked()
  await db.deleteForever(id)
  sync.onPurge(id)
  bumpActivity()
  return { ok: true }
}

// --- Интеграция с браузерным расширением ---

// Приводим URL/хост к «чистому» домену: https://www.Example.com/x -> example.com
function hostOf(input) {
  if (!input) return ''
  const s = String(input).trim()
  if (!s) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s
  try {
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return s
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .split('/')[0]
      .split(':')[0]
  }
}

// Совпадают ли домены записи и страницы (включая поддомены).
// Точка перед суффиксом защищает от ложных срабатываний вида
// «evil-example.com» против «example.com».
function hostMatches(itemHost, pageHost) {
  if (!itemHost || !pageHost) return false
  if (itemHost === pageHost) return true
  if (pageHost.endsWith('.' + itemHost)) return true
  if (itemHost.endsWith('.' + pageHost)) return true
  return false
}

// Поиск логинов/паролей для домена (для автозаполнения в браузере).
// Возвращает пустой список, если хранилище заблокировано.
//
// opts.allowTotp === true — добавить текущий код 2FA. Коды отдаются только
// Pipe Browser (см. bridge.js): обычные браузерные расширения получают лишь
// логин и пароль, чтобы одноразовые коды не уходили сторонним клиентам.
async function findCredentialsForHost(pageHost, opts) {
  if (!vault.isUnlocked()) return { locked: true, items: [] }
  const page = hostOf(pageHost)
  if (!page) return { locked: false, items: [] }
  const allowTotp = !!(opts && opts.allowTotp)
  const rows = await db.listItems({ includeDeleted: false })
  const out = []
  for (const row of rows) {
    if (row.deleted) continue
    let record
    try {
      record = itemsModel.forDetail(row)
    } catch {
      continue
    }
    if (!record) continue
    const itemHost = hostOf(record.url)
    if (!hostMatches(itemHost, page)) continue
    const item = {
      id: record.id,
      name: record.name || itemHost || page,
      username: record.username || '',
      password: record.password || '',
      url: record.url || '',
      host: itemHost,
      updatedAt: row.updated_at || record.updated_at || null,
    }
    if (allowTotp) {
      const current = totp.code(record.totpSecret)
      if (current) {
        item.hasTotp = true
        item.totp = {
          code: current.code,
          digits: current.digits,
          period: current.period,
          remaining: current.remaining,
        }
      }
    }
    out.push(item)
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  return { locked: false, items: out }
}

// Сохранение логина/пароля, введённых на сайте (по подтверждению пользователя).
// Если для этого домена и логина запись уже есть — обновляет пароль (с историей),
// иначе создаёт новую запись.
async function saveCredentialFromBrowser(payload) {
  if (!vault.isUnlocked()) return { ok: false, locked: true }
  const p = payload || {}
  const host = hostOf(p.host || p.url)
  const username = String(p.username == null ? '' : p.username)
  const password = String(p.password == null ? '' : p.password)
  if (!host) return { ok: false, error: 'Не удалось определить домен' }
  if (!password) return { ok: false, error: 'Пустой пароль' }

  const rows = await db.listItems({ includeDeleted: false })
  let existing = null
  for (const row of rows) {
    if (row.deleted) continue
    let record
    try {
      record = itemsModel.forDetail(row)
    } catch {
      continue
    }
    if (!record) continue
    if (hostOf(record.url) === host && String(record.username || '') === username) {
      existing = { row, record }
      break
    }
  }

  if (existing) {
    const r = existing.record
    const res = await updateItem(r.id, {
      name: r.name,
      username,
      password,
      email: r.email,
      apiKey: r.apiKey,
      url: r.url || p.url || 'https://' + host,
      notes: r.notes,
      totpSecret: r.totpSecret,
      customFields: r.customFields || [],
      tags: r.tags || [],
      favorite: r.favorite,
    })
    return { ok: true, id: res.id, updated: true }
  }

  const res = await createItem({
    name: p.name || host,
    username,
    password,
    url: p.url || 'https://' + host,
    tags: [],
    favorite: false,
  })
  return { ok: true, id: res.id, updated: false }
}

module.exports = {
  setNotifier,
  bootConnect,
  connect,
  disconnect,
  getState,
  // сброс запомненной ошибки подключения при смене хранилища
  clearError: () => {
    bootError = null
  },
  unlockWith,
  initializeVault,
  changeMaster,
  lockSession,
  bumpActivity,
  scheduleAutoLock,
  isLocked: () => !vault.isUnlocked(),
  listItems,
  getItem,
  createItem,
  updateItem,
  toggleFavorite,
  trashItem,
  restoreItem,
  purgeItem,
  fillEmptyTags,
  findCredentialsForHost,
  saveCredentialFromBrowser,
  syncNow: () => sync.syncNow(),
  syncStatus: () => sync.status(),
}
