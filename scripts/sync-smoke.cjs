// Smoke-тест движка синхронизации sync.js — с мок-бэкендами, без реальной БД.
// Подменяет модуль './db' у sync.js на фейковый, эмулирующий sqlite (локально) и mysql (удалённо).
const Module = require('module')
const path = require('node:path')
const fs = require('node:fs')

const syncPath = path.resolve(__dirname, '../electron/lib/sync.js')
const fakeDbPath = path.resolve(__dirname, '.fake-db.cjs')

// Перехват загрузки './db' ТОЛЬКО для sync.js → подсовываем фейковый бэкенд
const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, parent, ...rest) {
  if ((request === './db' || request.endsWith('/db')) && parent && parent.filename === syncPath) {
    return fakeDbPath
  }
  return origResolve.call(this, request, parent, ...rest)
}

// Полноценные фейковые бэкенды.
// sqlite — СИНХРОННЫЙ (как реальный better-sqlite3), mysql — асинхронный.
const makeSyncBackend = (store) => ({
  loadMeta: () => ({ ...store.meta }),
  saveMeta: (k, v) => { store.meta[k] = v },
  listItems: () => Array.from(store.items.values()).map((r) => ({ ...r, tags: r.tags || [] })),
  getItem: (id) => { const r = store.items.get(id); return r ? { ...r, tags: r.tags || [] } : null },
  createItem: (p) => { store.items.set(p.id, { ...p }); return p.id },
  updatePayload: (id, p) => { store.items.set(id, { ...store.items.get(id), ...p }) },
  deleteForever: (id) => { store.items.delete(id) },
  listTombstones: () => Array.from(store.tombs.values()),
  upsertTombstone: (id, ts) => { const e = store.tombs.get(id); if (!e || e.updated_at < ts) store.tombs.set(id, { id, updated_at: ts }) },
  deleteTombstone: (id) => { store.tombs.delete(id) },
})

const makeAsyncBackend = (store) => ({
  loadMeta: async () => ({ ...store.meta }),
  saveMeta: async (k, v) => { store.meta[k] = v },
  listItems: async () => Array.from(store.items.values()).map((r) => ({ ...r, tags: r.tags || [] })),
  getItem: async (id) => { const r = store.items.get(id); return r ? { ...r, tags: r.tags || [] } : null },
  createItem: async (p) => { store.items.set(p.id, { ...p }); return p.id },
  updatePayload: async (id, p) => { store.items.set(id, { ...store.items.get(id), ...p }) },
  deleteForever: async (id) => { store.items.delete(id) },
  listTombstones: async () => Array.from(store.tombs.values()),
  upsertTombstone: async (id, ts) => { const e = store.tombs.get(id); if (!e || e.updated_at < ts) store.tombs.set(id, { id, updated_at: ts }) },
  deleteTombstone: async (id) => { store.tombs.delete(id) },
})

const local = { meta: {}, items: new Map(), tombs: new Map() }
const remote = { meta: {}, items: new Map(), tombs: new Map() }
const fakeDb = {
  __local: local,
  __remote: remote,
  sqlite: makeSyncBackend(local),
  mysql: Object.assign(makeAsyncBackend(remote), {
    connect: async () => { fakeDb.__up = true },
    ping: async () => {},
  }),
  __up: false,
  remoteConfig: () => ({ host: 'x', database: 'y' }),
}
fs.writeFileSync(fakeDbPath, 'module.exports = global.__FAKE_DB__')
global.__FAKE_DB__ = fakeDb

const sync = require(syncPath)
sync.setNotifier(() => {})

let pass = 0, fail = 0
const check = (n, c) => { c ? (pass++, console.log('  PASS', n)) : (fail++, console.log('  FAIL', n)) }

function seedItem(store, id, name, updated_at, deleted = 0, data = 'ct') {
  store.items.set(id, { id, name, tags: ['t'], favorite: 0, deleted, data, created_at: '2026-01-01T00:00:00Z', updated_at })
}

async function run() {
  // настраиваем режим sync (пустой конфиг ок, т.к. remoteConfig мокнут)
  sync.configure('sync', { host: 'x', database: 'y' })

  // 1) локальная новая запись → должна уехать в remote
  seedItem(local, 'a', 'LocalOnly', '2026-01-02T00:00:00Z')
  let r = await sync.syncNow()
  check('sync ok', r.ok === true)
  check('local→remote push', remote.items.has('a'))

  // 2) remote новая запись → должна приехать локально
  seedItem(remote, 'b', 'RemoteOnly', '2026-01-02T00:00:00Z')
  await sync.syncNow()
  check('remote→local pull', local.items.has('b'))

  // 3) конфликт: remote новее → побеждает remote
  seedItem(local, 'c', 'OldLoc', '2026-01-01T00:00:00Z', 0, 'loc')
  seedItem(remote, 'c', 'NewRem', '2026-01-05T00:00:00Z', 0, 'rem')
  await sync.syncNow()
  check('LWW remote wins', local.items.get('c').name === 'NewRem' && local.items.get('c').data === 'rem')

  // 4) конфликт: local новее → побеждает local (уезжает в remote)
  seedItem(local, 'd', 'NewLoc', '2026-01-09T00:00:00Z', 0, 'loc')
  seedItem(remote, 'd', 'OldRem', '2026-01-03T00:00:00Z', 0, 'rem')
  await sync.syncNow()
  check('LWW local wins', remote.items.get('d').name === 'NewLoc' && remote.items.get('d').data === 'loc')

  // 5) tombstone: локальный purge → удаляет remote-запись и переносит tombstone
  seedItem(remote, 'e', 'ToPurge', '2026-01-01T00:00:00Z')
  local.items.delete('e')
  local.tombs.set('e', { id: 'e', updated_at: '2026-01-10T00:00:00Z' })
  await sync.syncNow()
  check('tombstone propagates', remote.tombs.has('e'))
  check('tombstone deletes remote item', !remote.items.has('e'))

  // 6) master meta: local пусто, remote есть → локально появляется
  remote.meta.master = JSON.stringify({ verifier: 'V1' })
  sync.configure('sync', { host: 'x', database: 'y' })
  await sync.syncNow()
  check('meta pulled from remote', JSON.parse(local.meta.master || '{}').verifier === 'V1')

  // 7) конфликт ключей: verifier разный → синхронизация приостанавливается
  local.meta.master = JSON.stringify({ verifier: 'V2' })
  const s = await sync.syncNow()
  check('key conflict detected', s.conflict === true && sync.status().conflict === true)

  // 8) offline: remote недоступен
  fakeDb.__up = false
  fakeDb.mysql.connect = async () => { throw new Error('down') }
  sync.configure('sync', { host: 'x', database: 'y' })
  const off = await sync.syncNow()
  check('offline detected', off.offline === true && sync.status().mysqlUp === false)

  console.log(`\nSYNC: ${pass} passed, ${fail} failed`)
  try { fs.unlinkSync(fakeDbPath) } catch {}
  process.exit(fail ? 1 : 0)
}

run().catch((e) => { console.error(e); process.exit(1) })
