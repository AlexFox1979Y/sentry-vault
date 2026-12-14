// Офлайн-первая двухсторонняя синхронизация SQLite ⇄ MySQL.
// Стратегия конфликтов — last-write-wins по полю updated_at (ISO-8601 строки
// сравниваются лексикографически — корректно, т.к. формат фиксированный).
// Безвозвратные удаления переносятся через таблицу tombstones.
const db = require('./db')

// Promise с таймаутом (дубль хелпера из db.js — чтобы не тянуть лишние связи)
function withTimeout(promise, ms, message) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message || 'Таймаут операции')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

let mode = 'sqlite'
let remoteConfig = null
let mysqlUp = false
let syncing = false
let running = false
let lastSyncAt = null
let lastError = null
let pendingChanges = false
let conflict = false
let retryTimer = null
let heartbeat = null
let notify = () => {}
let dirtyTimer = null

function setNotifier(fn) {
  notify = fn
}

function status() {
  return {
    mode,
    mysqlUp,
    syncing,
    running,
    lastSyncAt,
    lastError,
    pendingChanges,
    conflict,
    remoteConfigured: !!(remoteConfig && remoteConfig.host && remoteConfig.database),
  }
}

function emit() {
  notify('sync:status', status())
}

function configure(newMode, cfg) {
  mode = newMode
  remoteConfig = newMode === 'sync' ? (cfg || null) : null
  stopTimers()
  mysqlUp = false
  syncing = false
  running = false
  pendingChanges = false
  lastError = null
  lastSyncAt = null
  conflict = false
  if (newMode === 'sync') {
    startHeartbeat()
  }
  emit()
}

function stopTimers() {
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  if (dirtyTimer) {
    clearTimeout(dirtyTimer)
    dirtyTimer = null
  }
  if (heartbeat) {
    clearInterval(heartbeat)
    heartbeat = null
  }
}

function startHeartbeat() {
  stopTimers()
  // периодически проверяем: если есть неотправленные изменения или потеряна связь — пробуем синхронизироваться
  heartbeat = setInterval(() => {
    if (mode !== 'sync') return
    if (pendingChanges || !mysqlUp) {
      syncNow().catch(() => {})
    }
  }, 20000)
}

// Вызывается после каждого изменения данных в режиме sync —
// помечаем, что есть локальные изменения, и планируем фоновую отправку.
function markDirty() {
  if (mode !== 'sync') return
  pendingChanges = true
  emit()
  if (dirtyTimer) clearTimeout(dirtyTimer)
  dirtyTimer = setTimeout(() => syncNow().catch(() => {}), 600)
}

function scheduleRetry() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = setTimeout(() => syncNow().catch(() => {}), 15000)
}

// Записать tombstone о безвозвратном удалении (в режиме sync)
function onPurge(id) {
  if (mode !== 'sync') return
  db.sqlite.upsertTombstone(id, new Date().toISOString())
  markDirty()
}

async function ensureRemote() {
  if (mysqlUp) return true
  if (!remoteConfig || !remoteConfig.host || !remoteConfig.database) return false
  try {
    await db.mysql.connect(remoteConfig)
    mysqlUp = true
    lastError = null
    emit()
    return true
  } catch (e) {
    mysqlUp = false
    lastError = e && e.message ? e.message : String(e)
    return false
  }
}

function verifierOf(raw) {
  try {
    const r = typeof raw === 'string' ? JSON.parse(raw) : raw
    return r && r.verifier ? String(r.verifier) : null
  } catch {
    return null
  }
}

async function syncMeta() {
  const local = db.sqlite.loadMeta()
  const remote = await db.mysql.loadMeta()
  if (!local.master && remote.master) {
    db.sqlite.saveMeta('master', remote.master)
  } else if (local.master && !remote.master) {
    await db.mysql.saveMeta('master', local.master)
  } else if (local.master && remote.master) {
    const lv = verifierOf(local.master)
    const rv = verifierOf(remote.master)
    if (lv && rv && lv !== rv) return { keyConflict: true }
  }
  return { keyConflict: false }
}

// Подтянуть мастер-запись из MySQL, если локально её ещё нет (для перехода на sync
// поверх существующего MySQL-хранилища). Вызывается из service.connect до определения firstRun.
async function pullMetaIfNeeded() {
  if (mode !== 'sync') return
  const local = db.sqlite.loadMeta()
  if (local.master) return
  if (!remoteConfig || !remoteConfig.host || !remoteConfig.database) return
  try {
    await db.mysql.connect(remoteConfig)
    mysqlUp = true
    const remote = await db.mysql.loadMeta()
    if (remote.master) {
      db.sqlite.saveMeta('master', remote.master)
    }
    lastError = null
  } catch (e) {
    mysqlUp = false
  }
  emit()
}

async function syncItems() {
  const localRows = db.sqlite.listItems({ includeDeleted: true })
  const remoteRows = await db.mysql.listItems({ includeDeleted: true })
  const lmap = new Map(localRows.map((r) => [r.id, r]))
  const rmap = new Map(remoteRows.map((r) => [r.id, r]))

  for (const id of new Set([...lmap.keys(), ...rmap.keys()])) {
    const l = lmap.get(id)
    const r = rmap.get(id)
    if (l && !r) {
      await db.mysql.createItem(l)
    } else if (!l && r) {
      db.sqlite.createItem(r)
    } else if (l && r) {
      const lt = l.updated_at || ''
      const rt = r.updated_at || ''
      if (rt > lt) {
        db.sqlite.updatePayload(id, r)
      } else if (lt > rt) {
        await db.mysql.updatePayload(id, l)
      }
      // равны — ничего
    }
  }
}

async function syncTombstones() {
  const lt = db.sqlite.listTombstones()
  const rt = await db.mysql.listTombstones()
  const lmap = new Map(lt.map((t) => [t.id, t.updated_at]))
  const rmap = new Map(rt.map((t) => [t.id, t.updated_at]))

  for (const id of new Set([...lmap.keys(), ...rmap.keys()])) {
    const a = lmap.get(id)
    const b = rmap.get(id)
    const t = a && b ? (a > b ? a : b) : a || b
    if (!a) db.sqlite.upsertTombstone(id, t)
    if (!b) await db.mysql.upsertTombstone(id, t)

    // применяем hard-delete, если запись существует и "старше" tombstone
    const li = db.sqlite.getItem(id)
    if (li && (li.updated_at || '') <= t) db.sqlite.deleteForever(id)
    const ri = await db.mysql.getItem(id)
    if (ri && (ri.updated_at || '') <= t) await db.mysql.deleteForever(id)
  }
}

async function syncNow() {
  if (mode !== 'sync') return { ok: false, reason: 'not-sync' }
  if (running) return { ok: false, busy: true }
  running = true
  syncing = true
  emit()
  // Сторожевой таймер: если MySQL «молчит» (TCP принят, ответа нет),
  // принудительно завершаем синхронизацию по таймауту, чтобы плашка
  // «Идёт синхронизация…» не висела вечно.
  const watchdog = setTimeout(() => {
    if (running) {
      lastError = 'Таймаут синхронизации — сервер не отвечает'
      mysqlUp = false
      emit()
    }
  }, 15000)
  try {
    const up = await ensureRemote()
    if (!up) {
      emit()
      scheduleRetry()
      return { ok: false, offline: true }
    }
    const metaRes = await withTimeout(syncMeta(), 12000, 'Таймаут чтения метаданных')
    if (metaRes.keyConflict) {
      conflict = true
      lastError = 'Мастер-пароли на устройствах различаются — синхронизация приостановлена'
      emit()
      return { ok: false, conflict: true }
    }
    conflict = false
    await withTimeout(syncItems(), 12000, 'Таймаут передачи записей')
    await withTimeout(syncTombstones(), 12000, 'Таймаут передачи удалений')
    pendingChanges = false
    lastSyncAt = new Date().toISOString()
    lastError = null
    return { ok: true }
  } catch (e) {
    lastError = e && e.message ? e.message : String(e)
    mysqlUp = false
    scheduleRetry()
    return { ok: false, error: lastError }
  } finally {
    clearTimeout(watchdog)
    syncing = false
    running = false
    emit()
  }
}

// первичный запуск синхронизации после подключения в режиме sync
function kick() {
  if (mode !== 'sync') return
  scheduleRetry()
  syncNow().catch(() => {})
}

module.exports = {
  setNotifier,
  configure,
  markDirty,
  onPurge,
  syncNow,
  kick,
  pullMetaIfNeeded,
  status,
}