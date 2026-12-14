// Smoke-тест SQLite-бэкенда и движка синхронизации без GUI.
// Подменяет модуль 'electron' заглушкой app.getPath().
const Module = require('module')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svtest-'))
const stubPath = path.join(__dirname, '.electron-stub.cjs')
const escaped = dir.replace(/\\/g, '\\\\')
fs.writeFileSync(stubPath, `module.exports = { app: { getPath: () => "${escaped}" } }`)

const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, ...args) {
  if (request === 'electron') return stubPath
  return origResolve.call(this, request, ...args)
}

const sqlite = require('../electron/lib/sqlite.js')
let pass = 0
let fail = 0
function check(name, cond) {
  if (cond) { pass++; console.log('  PASS', name) } else { fail++; console.log('  FAIL', name) }
}

sqlite.connect()
sqlite.saveMeta('master', JSON.stringify({ verifier: 'abc', salt: '00' }))
check('meta roundtrip', JSON.parse(sqlite.loadMeta().master).verifier === 'abc')

sqlite.createItem({ id: 'i-1', name: 'Сайт', tags: ['работа', 'личное'], favorite: 1, deleted: 0, data: '{"iv":"x"}', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' })
check('create + id', sqlite.getItem('i-1').id === 'i-1')
check('tags parsed as array', sqlite.getItem('i-1').tags.length === 2)

sqlite.touch('i-1', 0, 0)
const row = sqlite.getItem('i-1')
check('touch favorite/deleted', row.favorite === 0 && row.deleted === 0)

sqlite.updatePayload('i-1', { name: 'Сайт v2', tags: ['тест'], favorite: 0, deleted: 0, data: '{"iv":"y"}', updated_at: '2026-02-01T00:00:00Z' })
check('update payload', sqlite.getItem('i-1').name === 'Сайт v2' && sqlite.getItem('i-1').tags[0] === 'тест')

sqlite.createItem({ id: 'i-2', name: 'Старое', tags: [], favorite: 0, deleted: 1, data: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' })
check('soft-deleted hidden', sqlite.listItems({}).every((r) => r.id !== 'i-2'))
check('includeDeleted shows', sqlite.listItems({ includeDeleted: true }).length === 2)

sqlite.upsertTombstone('i-2', '2026-01-02T00:00:00Z')
check('tombstone upsert', sqlite.listTombstones().length === 1)
sqlite.upsertTombstone('i-2', '2026-01-03T00:00:00Z')
check('tombstone overwrite', sqlite.listTombstones()[0].updated_at === '2026-01-03T00:00:00Z')
sqlite.deleteTombstone('i-2')
check('tombstone delete', sqlite.listTombstones().length === 0)

sqlite.deleteForever('i-1')
check('deleteForever', sqlite.countAll() === 1)

sqlite.disconnect()
// переоткрытие — данные сохраняются на диске (persistence)
sqlite.connect()
check('reopen persistence', sqlite.countAll() === 1 && JSON.parse(sqlite.loadMeta().master).verifier === 'abc')
sqlite.disconnect()

try { fs.unlinkSync(stubPath) } catch {}
console.log(`\nSQLITE: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
