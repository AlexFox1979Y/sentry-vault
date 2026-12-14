// Профили (локальные хранилища) и режим «Чужой ПК».
//
// Профиль — это отдельный набор локальных данных: settings.json (подключение к
// базе) и vault.sqlite3 (офлайн-копия). Мастер-пароль в профиле не хранится:
// он проверяется по записи в самой базе (sv_meta), поэтому у каждого профиля
// может быть свой пароль и своя база — в том числе на том же MySQL-сервере.
//
// Раскладка на диске:
//   %APPDATA%\Sentry Vault\
//     profiles.json                 список профилей и активный
//     profiles\<id>\settings.json   подключение к базе (пароль — DPAPI-блоб)
//     profiles\<id>\vault.sqlite3   локальная копия / офлайн-хранилище
//     profiles\<id>\demo-vault\     демо-данные
//
// Старая версия держала settings.json и vault.sqlite3 прямо в корне — при первом
// запуске они переезжают в профиль «Основное».
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const VERSION = 1

const ROOT = () => app.getPath('userData')
const REG_FILE = () => path.join(ROOT(), 'profiles.json')
const PROFILES_DIR = () => path.join(ROOT(), 'profiles')

// id короткий: он виден только в путях, но это удобнее, чем uuid
function newId() {
  return 'p-' + crypto.randomBytes(4).toString('hex')
}

let reg = null // { version, active, profiles: [{ id, name, guest, createdAt, lastUsedAt }] }

function emptyRegistry() {
  return { version: VERSION, active: null, profiles: [] }
}

function readRegistryRaw() {
  try {
    if (!fs.existsSync(REG_FILE())) return null
    const raw = fs.readFileSync(REG_FILE(), 'utf8').replace(/^\uFEFF/, '').trim()
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.profiles)) return null
    return {
      version: VERSION,
      active: parsed.active || null,
      profiles: parsed.profiles
        .filter((p) => p && typeof p.id === 'string' && p.id)
        .map((p) => ({
          id: p.id,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Хранилище',
          guest: !!p.guest,
          createdAt: p.createdAt || new Date().toISOString(),
          lastUsedAt: p.lastUsedAt || null,
        })),
    }
  } catch {
    return null
  }
}

function writeRegistry() {
  if (!reg) return
  const tmp = REG_FILE() + '.tmp'
  try {
    fs.mkdirSync(ROOT(), { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(reg, null, 2), 'utf8')
    fs.renameSync(tmp, REG_FILE())
  } catch {
    try {
      fs.writeFileSync(REG_FILE(), JSON.stringify(reg, null, 2), 'utf8')
    } catch {
      // диск недоступен — работаем без сохранения списка профилей
    }
    try {
      fs.unlinkSync(tmp)
    } catch {}
  }
}

function dataDir(id) {
  return path.join(PROFILES_DIR(), id || '')
}

function ensureDir(id) {
  const d = dataDir(id)
  fs.mkdirSync(d, { recursive: true })
  return d
}

function find(id) {
  return (reg && reg.profiles.find((p) => p.id === id)) || null
}

// Переносит данные старой версии (settings.json и vault.sqlite3 в корне
// userData) в профиль «Основное».
function migrateLegacy() {
  const root = ROOT()
  const legacy = [
    'settings.json',
    'settings.json.bak',
    'vault.sqlite3',
    'vault.sqlite3-wal',
    'vault.sqlite3-shm',
  ]
  const hasLegacy = legacy.some((f) => fs.existsSync(path.join(root, f))) || fs.existsSync(path.join(root, 'demo-vault'))
  if (!hasLegacy) return null

  const id = newId()
  const dir = ensureDir(id)
  const moved = []
  for (const f of legacy) {
    const from = path.join(root, f)
    if (!fs.existsSync(from)) continue
    try {
      fs.renameSync(from, path.join(dir, f))
      moved.push(f)
    } catch {
      // файл занят — копируем
      try {
        fs.copyFileSync(from, path.join(dir, f))
        fs.unlinkSync(from)
        moved.push(f)
      } catch {}
    }
  }
  const legacyDemo = path.join(root, 'demo-vault')
  if (fs.existsSync(legacyDemo)) {
    try {
      fs.renameSync(legacyDemo, path.join(dir, 'demo-vault'))
      moved.push('demo-vault')
    } catch {}
  }
  const entry = { id, name: 'Основное', guest: false, createdAt: new Date().toISOString(), lastUsedAt: new Date().toISOString() }
  return { entry, moved }
}

function ensureDirs() {
  fs.mkdirSync(PROFILES_DIR(), { recursive: true })
}

// Инициализация реестра при старте: читает реестр, при первом запуске переносит
// старые данные. Ничего не удаляет — это делает init(), и только в основном
// экземпляре приложения (второй экземпляр не должен трогать чужие профили).
function load() {
  if (reg) return reg
  ensureDirs()
  const loaded = readRegistryRaw()
  if (loaded) {
    reg = loaded
  } else {
    reg = emptyRegistry()
    const legacy = migrateLegacy()
    if (legacy) {
      reg.profiles.push(legacy.entry)
      reg.active = legacy.entry.id
      writeRegistry()
      console.log('profile: перенесены данные старой версии →', legacy.entry.id, legacy.moved.join(', '))
    } else {
      writeRegistry()
    }
  }
  if (reg.active && !find(reg.active)) reg.active = reg.profiles[0] ? reg.profiles[0].id : null
  return reg
}

// Полная инициализация: плюс удаление «чужого ПК» от прошлого запуска.
function init() {
  load()

  // хвосты гостевых профилей от прошлых запусков
  const stale = reg.profiles.filter((p) => p.guest)
  for (const p of stale) {
    removeDir(p.id)
    console.log('profile: удалён профиль «Чужой ПК» от прошлого запуска')
  }
  if (stale.length) {
    reg.profiles = reg.profiles.filter((p) => !p.guest)
    if (!find(reg.active)) reg.active = reg.profiles[0] ? reg.profiles[0].id : null
    writeRegistry()
  }

  if (reg.active && !find(reg.active)) reg.active = reg.profiles[0] ? reg.profiles[0].id : null
  return list()
}

function removeDir(id) {
  try {
    fs.rmSync(dataDir(id), { recursive: true, force: true })
  } catch {
    // файл занят (например, открыт SQLite) — попробуем удалить по частям
    try {
      for (const f of fs.readdirSync(dataDir(id))) {
        try {
          fs.rmSync(path.join(dataDir(id), f), { recursive: true, force: true })
        } catch {}
      }
    } catch {}
  }
}

function list() {
  load()
  return reg.profiles.map((p) => ({ ...p, active: p.id === reg.active }))
}

function currentId() {
  load()
  return reg.active
}

function current() {
  load()
  return find(reg.active)
}

function isGuest() {
  const p = current()
  return !!(p && p.guest)
}

function create(opts = {}) {
  load()
  const entry = {
    id: newId(),
    name: (opts.name || '').trim() || (opts.guest ? 'Чужой ПК' : 'Хранилище'),
    guest: !!opts.guest,
    createdAt: new Date().toISOString(),
    lastUsedAt: new Date().toISOString(),
  }
  ensureDir(entry.id)
  reg.profiles.push(entry)
  if (opts.activate !== false) reg.active = entry.id
  writeRegistry()
  return { ...entry }
}

function setActive(id) {
  load()
  if (!find(id)) return { ok: false, error: 'Профиль не найден' }
  reg.active = id
  const p = find(id)
  p.lastUsedAt = new Date().toISOString()
  writeRegistry()
  return { ok: true, profile: { ...p } }
}

function rename(id, name) {
  load()
  const p = find(id)
  if (!p) return { ok: false, error: 'Профиль не найден' }
  const clean = String(name || '').trim()
  if (!clean) return { ok: false, error: 'Имя не может быть пустым' }
  p.name = clean.slice(0, 60)
  writeRegistry()
  return { ok: true, profile: { ...p } }
}

function setGuest(id, guest) {
  load()
  const p = find(id || reg.active)
  if (!p) return { ok: false, error: 'Профиль не найден' }
  p.guest = !!guest
  if (p.guest && p.name === 'Хранилище') p.name = 'Чужой ПК'
  writeRegistry()
  return { ok: true, profile: { ...p } }
}

// Удаление профиля вместе с локальными данными. Возвращает новый активный.
function remove(id) {
  load()
  const idx = reg.profiles.findIndex((p) => p.id === id)
  if (idx < 0) return { ok: false, error: 'Профиль не найден' }
  removeDir(id)
  reg.profiles.splice(idx, 1)
  if (!find(reg.active)) reg.active = reg.profiles[0] ? reg.profiles[0].id : null
  writeRegistry()
  return { ok: true, active: reg.active, profiles: list() }
}

// Стирание локальных данных без удаления самого профиля: кэш SQLite, демо-данные
// и файл подключения (вместе с DPAPI-блобом пароля). Удалённая база не трогается.
function wipeLocal(id, opts = {}) {
  load()
  const pid = id || reg.active
  if (!pid) return { ok: false, error: 'Нет активного профиля' }
  const dir = dataDir(pid)
  const keep = new Set(opts.keep || [])
  const targets = ['vault.sqlite3', 'vault.sqlite3-wal', 'vault.sqlite3-shm', 'demo-vault']
  if (!keep.has('settings')) targets.push('settings.json', 'settings.json.bak', 'settings.json.tmp')
  const removed = []
  for (const t of targets) {
    const p = path.join(dir, t)
    if (!fs.existsSync(p)) continue
    try {
      fs.rmSync(p, { recursive: true, force: true })
      removed.push(t)
    } catch {}
  }
  return { ok: true, removed }
}

function info() {
  const p = current()
  return {
    id: p ? p.id : null,
    name: p ? p.name : null,
    guest: !!(p && p.guest),
    dir: p ? dataDir(p.id) : null,
    profiles: list(),
  }
}

module.exports = {
  init,
  load,
  list,
  currentId,
  current,
  isGuest,
  create,
  setActive,
  rename,
  setGuest,
  remove,
  wipeLocal,
  info,
  dataDir,
  ensureDir,
  ROOT,
}