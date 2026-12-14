// Слой хранилища. Три бэкенда:
//  - mysql : удалённая/локальная MySQL (mysql2). Данные как ciphertext.
//  - sqlite: локальный файл SQLite (better-sqlite3) — offline-first.
//  - demo  : локальные JSON-файлы (легаси/проверка UI без БД).
// Режимы сессии: 'mysql' | 'sqlite' | 'sync' (sqlite-локально + mysql-удалённо) | 'demo'.
// В режиме 'sync' чтение/запись идёт в SQLite, а MySQL используется движком синхронизации.
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const sqliteBackend = require('./sqlite')
const profile = require('./profile')

let pool = null
let sessionMode = null // 'mysql' | 'sqlite' | 'sync' | 'demo'
let activeMode = null // 'mysql' | 'sqlite' | 'demo'  (фактический бэкенд чтения/записи)
let syncRemoteConfig = null // MySQL-конфиг для режима 'sync'

function uuid() {
  return crypto.randomUUID()
}

function nowISO() {
  return new Date().toISOString()
}

function stripSensitive(row) {
  if (!row) return row
  return { id: row.id, name: row.name, tags: row.tags, favorite: row.favorite, deleted: row.deleted, updated_at: row.updated_at }
}

// Нормализуем tags: в БД это JSON-строка, наружу отдаём массив.
function parseTags(v) {
  try {
    const a = JSON.parse(v || '[]')
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// MySQL
// ---------------------------------------------------------------------------
// Promise с таймаутом — защищает от «вечного» ожидания, когда сервер
// принимает TCP-соединение, но не отвечает на handshake/запросы.
function withTimeout(promise, ms, message) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message || 'Таймаут операции')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function mysqlConnect(config) {
  if (pool) {
    try {
      await withTimeout(pool.end(), 5000, 'Таймаут закрытия старого пула')
    } catch {}
    pool = null
  }
  const mysql = require('mysql2/promise')
  const dbName = (config.database || '').trim()
  if (!dbName) throw new Error('Укажите имя базы данных (database)')

  // 1. временное соединение без выбора БД — чтобы создать её, если отсутствует
  const boot = await withTimeout(
    mysql.createConnection({
      host: config.host || '127.0.0.1',
      port: Number(config.port) || 3306,
      user: config.user || 'root',
      password: config.password || '',
      ssl: config.ssl ? {} : undefined,
      charset: 'utf8mb4',
      connectTimeout: 8000,
    }),
    10000,
    'Сервер MySQL не отвечает (таймаут подключения)',
  )
  try {
    await withTimeout(
      boot.query(`CREATE DATABASE IF NOT EXISTS \`${dbName.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`),
      8000,
      'Таймаут создания базы данных',
    )
  } catch {
    /* нет прав — ок, если БД уже существует */
  } finally {
    await boot.end().catch(() => {})
  }

  // 2. основной пул с указанием БД
  pool = mysql.createPool({
    host: config.host || '127.0.0.1',
    port: Number(config.port) || 3306,
    user: config.user || 'root',
    password: config.password || '',
    database: dbName,
    waitForConnections: true,
    connectionLimit: 4,
    ssl: config.ssl ? {} : undefined,
    charset: 'utf8mb4',
    multipleStatements: true,
    connectTimeout: 8000,
  })
  await withTimeout(pool.query('SELECT 1'), 8000, 'Сервер MySQL не отвечает (таймаут проверки соединения)')
  await withTimeout(mysqlProvision(), 10000, 'Таймаут подготовки таблиц (provision)')
  return { ok: true }
}

async function mysqlPing() {
  if (!pool) throw new Error('Нет соединения')
  await withTimeout(pool.query('SELECT 1'), 8000, 'MySQL не отвечает (ping)')
}

async function mysqlProvision() {
  // префикс таблиц — отдельное пространство именно этого приложения
  const P = 'sv_'
  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`${P}meta\` (
      k VARCHAR(64) PRIMARY KEY,
      v TEXT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    CREATE TABLE IF NOT EXISTS \`${P}items\` (
      id VARCHAR(36) PRIMARY KEY,
      name TEXT NULL,
      tags TEXT NULL,
      favorite TINYINT NOT NULL DEFAULT 0,
      deleted TINYINT NOT NULL DEFAULT 0,
      data LONGTEXT NULL,
      created_at VARCHAR(40) NULL,
      updated_at VARCHAR(40) NULL,
      INDEX idx_favorite (favorite),
      INDEX idx_deleted (deleted)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    CREATE TABLE IF NOT EXISTS \`${P}tombstones\` (
      id VARCHAR(36) PRIMARY KEY,
      updated_at VARCHAR(40) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `)
}

async function mysqlLoadMeta() {
  const [rows] = await pool.query('SELECT k, v FROM `sv_meta`')
  const map = {}
  for (const r of rows) map[r.k] = r.v
  return map
}

async function mysqlSaveMeta(key, value) {
  await pool.query('INSERT INTO `sv_meta` (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [key, value])
}

function mysqlRow(r) {
  return r
    ? {
        id: r.id,
        name: r.name,
        tags: parseTags(r.tags),
        favorite: r.favorite ? 1 : 0,
        deleted: r.deleted ? 1 : 0,
        data: r.data,
        created_at: r.created_at,
        updated_at: r.updated_at,
      }
    : null
}

async function mysqlListItems(opts = {}) {
  let q = 'SELECT id, name, tags, favorite, deleted, data, created_at, updated_at FROM `sv_items`'
  if (!opts.includeDeleted) q += ' WHERE deleted = 0'
  q += ' ORDER BY updated_at DESC'
  const [rows] = await pool.query(q)
  return rows.map(mysqlRow)
}

async function mysqlGetItem(id) {
  const [rows] = await pool.query('SELECT * FROM `sv_items` WHERE id = ?', [id])
  return mysqlRow(rows[0] || null)
}

async function mysqlUpdatePayload(id, payload) {
  await pool.query('UPDATE `sv_items` SET name = ?, tags = ?, favorite = ?, deleted = ?, data = ?, updated_at = ? WHERE id = ?', [
    payload.name == null ? '' : String(payload.name),
    payload.tags == null ? '[]' : JSON.stringify(payload.tags),
    payload.favorite ? 1 : 0,
    payload.deleted ? 1 : 0,
    payload.data || '',
    payload.updated_at || nowISO(),
    id,
  ])
}

async function mysqlCreateItem(payload) {
  const id = payload.id || uuid()
  await pool.query('INSERT INTO `sv_items` (id, name, tags, favorite, deleted, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', [
    id,
    payload.name == null ? '' : String(payload.name),
    payload.tags == null ? '[]' : JSON.stringify(payload.tags),
    payload.favorite ? 1 : 0,
    payload.deleted ? 1 : 0,
    payload.data || '',
    payload.created_at || nowISO(),
    payload.updated_at || nowISO(),
  ])
  return id
}

async function mysqlTouch(id, favorite, deleted) {
  await pool.query('UPDATE `sv_items` SET favorite = ?, deleted = ?, updated_at = ? WHERE id = ?', [
    favorite ? 1 : 0,
    deleted ? 1 : 0,
    nowISO(),
    id,
  ])
}

async function mysqlDeleteForever(id) {
  await pool.query('DELETE FROM `sv_items` WHERE id = ?', [id])
}

async function mysqlCountAll() {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM `sv_items`')
  return Number(rows[0].n)
}

async function mysqlListTombstones() {
  const [rows] = await pool.query('SELECT id, updated_at FROM `sv_tombstones`')
  return rows
}

async function mysqlUpsertTombstone(id, ts) {
  await pool.query('INSERT INTO `sv_tombstones` (id, updated_at) VALUES (?, ?) ON DUPLICATE KEY UPDATE updated_at = VALUES(updated_at)', [id, ts || nowISO()])
}

async function mysqlDeleteTombstone(id) {
  await pool.query('DELETE FROM `sv_tombstones` WHERE id = ?', [id])
}

async function mysqlDisconnect() {
  if (pool) {
    try {
      await withTimeout(pool.end(), 5000, 'Таймаут закрытия пула')
    } catch {}
    pool = null
  }
}

// ---------------------------------------------------------------------------
// Demo (JSON-файлы)
// ---------------------------------------------------------------------------
function demoDir() {
  const id = profile.currentId()
  return path.join(id ? profile.dataDir(id) : app.getPath('userData'), 'demo-vault')
}

function demoFile(name) {
  return path.join(demoDir(), name)
}

function demoReadJson(name, fallback) {
  try {
    if (!fs.existsSync(demoFile(name))) return fallback
    return JSON.parse(fs.readFileSync(demoFile(name), 'utf8'))
  } catch {
    return fallback
  }
}

function demoWriteJson(name, data) {
  fs.mkdirSync(demoDir(), { recursive: true })
  fs.writeFileSync(demoFile(name), JSON.stringify(data, null, 2), 'utf8')
}

async function demoConnect() {
  fs.mkdirSync(demoDir(), { recursive: true })
  return { ok: true }
}

function demoLoadMeta() {
  return demoReadJson('meta.json', {})
}

function demoSaveMeta(key, value) {
  const meta = demoLoadMeta()
  meta[key] = value
  demoWriteJson('meta.json', meta)
}

function demoListItems() {
  const all = demoReadJson('items.json', [])
  return all.map((r) => ({
    id: r.id,
    name: r.name,
    tags: Array.isArray(r.tags) ? r.tags : parseTags(r.tags),
    favorite: r.favorite,
    deleted: r.deleted,
    data: r.data,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }))
}

function demoGetItem(id) {
  const all = demoReadJson('items.json', [])
  const r = all.find((x) => x.id === id) || null
  return r ? { ...r, tags: Array.isArray(r.tags) ? r.tags : parseTags(r.tags) } : null
}

function demoWriteItems(arr) {
  demoWriteJson('items.json', arr)
}

function demoUpdatePayload(id, payload) {
  const all = demoReadJson('items.json', [])
  const idx = all.findIndex((r) => r.id === id)
  if (idx < 0) return
  all[idx] = { ...all[idx], ...payload }
  demoWriteItems(all)
}

function demoCreateItem(payload) {
  const all = demoReadJson('items.json', [])
  const id = payload.id || uuid()
  all.push({ ...payload, id })
  demoWriteItems(all)
  return id
}

function demoTouch(id, favorite, deleted) {
  demoUpdatePayload(id, { favorite: favorite ? 1 : 0, deleted: deleted ? 1 : 0, updated_at: nowISO() })
}

function demoDeleteForever(id) {
  const all = demoReadJson('items.json', [])
  demoWriteItems(all.filter((r) => r.id !== id))
}

function demoCountAll() {
  return demoReadJson('items.json', []).length
}

async function demoDisconnect() {}

// ---------------------------------------------------------------------------
// Диспетчер
// ---------------------------------------------------------------------------
function normalizeMode(m) {
  if (m === 'sync' || m === 'sqlite' || m === 'mysql' || m === 'demo') return m
  return 'demo'
}

async function disconnectInternal() {
  if (pool) await mysqlDisconnect()
  sqliteBackend.disconnect()
  // сбрасываем и режим: иначе после «стереть локальные данные» приложение
  // продолжало бы считать себя подключённым к удалённой базе
  activeMode = null
  sessionMode = null
  syncRemoteConfig = null
}

async function connect(config) {
  const mode = normalizeMode(config && config.mode)
  await disconnectInternal()
  if (mode === 'demo') {
    await demoConnect()
    activeMode = 'demo'
    sessionMode = 'demo'
  } else if (mode === 'sqlite') {
    sqliteBackend.connect()
    activeMode = 'sqlite'
    sessionMode = 'sqlite'
  } else if (mode === 'sync') {
    sqliteBackend.connect()
    activeMode = 'sqlite'
    sessionMode = 'sync'
    syncRemoteConfig = {
      host: config.host || '127.0.0.1',
      port: Number(config.port) || 3306,
      user: config.user || '',
      password: config.password || '',
      database: config.database || '',
      ssl: !!config.ssl,
    }
  } else {
    // mysql
    await mysqlConnect(config)
    activeMode = 'mysql'
    sessionMode = 'mysql'
  }
  return { ok: true, mode: sessionMode }
}

function requireActive() {
  if (!activeMode) throw new Error('Хранилище не настроено')
}

function loadMeta() {
  requireActive()
  if (activeMode === 'mysql') return mysqlLoadMeta()
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.loadMeta())
  return Promise.resolve(demoLoadMeta())
}

function saveMeta(k, v) {
  requireActive()
  if (activeMode === 'mysql') return mysqlSaveMeta(k, v)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.saveMeta(k, v))
  return Promise.resolve(demoSaveMeta(k, v))
}

function listItems(opts) {
  requireActive()
  if (activeMode === 'mysql') return mysqlListItems(opts)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.listItems(opts))
  return Promise.resolve(demoListItems())
}

function getItem(id) {
  requireActive()
  if (activeMode === 'mysql') return mysqlGetItem(id)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.getItem(id))
  return Promise.resolve(demoGetItem(id))
}

function createItem(p) {
  requireActive()
  if (activeMode === 'mysql') return mysqlCreateItem(p)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.createItem(p))
  return Promise.resolve(demoCreateItem(p))
}

function updateItem(id, p) {
  requireActive()
  if (activeMode === 'mysql') return mysqlUpdatePayload(id, p)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.updatePayload(id, p))
  return Promise.resolve(demoUpdatePayload(id, p))
}

function touch(id, fav, del) {
  requireActive()
  if (activeMode === 'mysql') return mysqlTouch(id, fav, del)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.touch(id, fav, del))
  return Promise.resolve(demoTouch(id, fav, del))
}

function deleteForever(id) {
  requireActive()
  if (activeMode === 'mysql') return mysqlDeleteForever(id)
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.deleteForever(id))
  return Promise.resolve(demoDeleteForever(id))
}

function countAll() {
  requireActive()
  if (activeMode === 'mysql') return mysqlCountAll()
  if (activeMode === 'sqlite') return Promise.resolve(sqliteBackend.countAll())
  return Promise.resolve(demoCountAll())
}

module.exports = {
  connect,
  disconnect: disconnectInternal,
  // sessionMode — пользовательский режим ('mysql'|'sqlite'|'sync'|'demo')
  mode: () => sessionMode,
  isSync: () => sessionMode === 'sync',
  remoteConfig: () => (sessionMode === 'sync' ? syncRemoteConfig : null),
  loadMeta,
  saveMeta,
  listItems,
  getItem,
  createItem,
  updateItem,
  touch,
  deleteForever,
  countAll,
  stripSensitive,
  metaTable: () => (activeMode === 'mysql' ? 'sv_meta' : activeMode),
  // Низкоуровневые бэкенды для движка синхронизации
  mysql: {
    connect: mysqlConnect,
    disconnect: mysqlDisconnect,
    ping: mysqlPing,
    loadMeta: mysqlLoadMeta,
    saveMeta: mysqlSaveMeta,
    listItems: mysqlListItems,
    getItem: mysqlGetItem,
    createItem: mysqlCreateItem,
    updatePayload: mysqlUpdatePayload,
    touch: mysqlTouch,
    deleteForever: mysqlDeleteForever,
    countAll: mysqlCountAll,
    listTombstones: mysqlListTombstones,
    upsertTombstone: mysqlUpsertTombstone,
    deleteTombstone: mysqlDeleteTombstone,
  },
  sqlite: sqliteBackend,
}