// Локальное SQLite-хранилище (better-sqlite3). Синхронное, offline-first.
// Схема зеркалит MySQL-таблицы (sv_meta, sv_items, sv_tombstones), чтобы
// двухсторонняя синхронизация работала по одинаковой логике на обеих сторонах.
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const profile = require('./profile')

let db = null

function uuid() {
  return crypto.randomUUID()
}

function nowISO() {
  return new Date().toISOString()
}

function file() {
  // файл — внутри профиля: несколько хранилищ на одном ПК не смешиваются
  const id = profile.currentId()
  return path.join(id ? profile.dataDir(id) : app.getPath('userData'), 'vault.sqlite3')
}

function open() {
  if (db) return db
  const Database = require('better-sqlite3')
  const f = file()
  fs.mkdirSync(path.dirname(f), { recursive: true })
  db = new Database(f)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS sv_meta (
      k TEXT PRIMARY KEY,
      v TEXT
    );
    CREATE TABLE IF NOT EXISTS sv_items (
      id TEXT PRIMARY KEY,
      name TEXT,
      tags TEXT,
      favorite INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      data TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_items_deleted ON sv_items(deleted);
    CREATE TABLE IF NOT EXISTS sv_tombstones (
      id TEXT PRIMARY KEY,
      updated_at TEXT
    );
  `)
  return db
}

function parseTags(v) {
  try {
    const a = JSON.parse(v || '[]')
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}

function mapRow(r) {
  if (!r) return null
  return {
    id: r.id,
    name: r.name,
    tags: parseTags(r.tags),
    favorite: r.favorite ? 1 : 0,
    deleted: r.deleted ? 1 : 0,
    data: r.data,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }
}

function connect() {
  try {
    open()
  } catch (e) {
    throw new Error('SQLite: ' + (e && e.message ? e.message : String(e)))
  }
  return { ok: true }
}

function disconnect() {
  if (db) {
    try {
      db.close()
    } catch {}
    db = null
  }
}

function isOpen() {
  return !!db
}

function loadMeta() {
  const rows = open().prepare('SELECT k, v FROM sv_meta').all()
  const map = {}
  for (const r of rows) map[r.k] = r.v
  return map
}

function saveMeta(k, v) {
  open()
    .prepare('INSERT INTO sv_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
    .run(k, v)
}

function listItems(opts = {}) {
  const rows = opts.includeDeleted
    ? open().prepare('SELECT * FROM sv_items ORDER BY updated_at DESC').all()
    : open().prepare('SELECT * FROM sv_items WHERE deleted = 0 ORDER BY updated_at DESC').all()
  return rows.map(mapRow)
}

function getItem(id) {
  return mapRow(open().prepare('SELECT * FROM sv_items WHERE id = ?').get(id))
}

function createItem(payload) {
  const id = payload.id || uuid()
  open()
    .prepare(
      'INSERT INTO sv_items (id, name, tags, favorite, deleted, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      id,
      payload.name == null ? '' : String(payload.name),
      payload.tags == null ? '[]' : JSON.stringify(payload.tags),
      payload.favorite ? 1 : 0,
      payload.deleted ? 1 : 0,
      payload.data || '',
      payload.created_at || nowISO(),
      payload.updated_at || nowISO(),
    )
  return id
}

function updatePayload(id, payload) {
  open()
    .prepare('UPDATE sv_items SET name = ?, tags = ?, favorite = ?, deleted = ?, data = ?, updated_at = ? WHERE id = ?')
    .run(
      payload.name == null ? '' : String(payload.name),
      payload.tags == null ? '[]' : JSON.stringify(payload.tags),
      payload.favorite ? 1 : 0,
      payload.deleted ? 1 : 0,
      payload.data || '',
      payload.updated_at || nowISO(),
      id,
    )
}

function touch(id, favorite, deleted) {
  open()
    .prepare('UPDATE sv_items SET favorite = ?, deleted = ?, updated_at = ? WHERE id = ?')
    .run(favorite ? 1 : 0, deleted ? 1 : 0, nowISO(), id)
}

function deleteForever(id) {
  open().prepare('DELETE FROM sv_items WHERE id = ?').run(id)
}

function countAll() {
  return Number(open().prepare('SELECT COUNT(*) AS n FROM sv_items').get().n)
}

// --- Tombstones (безвозвратные удаления) ---
function listTombstones() {
  return open().prepare('SELECT id, updated_at FROM sv_tombstones').all()
}

function upsertTombstone(id, ts) {
  open()
    .prepare('INSERT INTO sv_tombstones (id, updated_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at')
    .run(id, ts || nowISO())
}

function deleteTombstone(id) {
  open().prepare('DELETE FROM sv_tombstones WHERE id = ?').run(id)
}

module.exports = {
  connect,
  disconnect,
  isOpen,
  loadMeta,
  saveMeta,
  listItems,
  getItem,
  createItem,
  updatePayload,
  touch,
  deleteForever,
  countAll,
  listTombstones,
  upsertTombstone,
  deleteTombstone,
}