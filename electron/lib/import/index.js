// Импорт паролей из браузеров и CSV.
//
// Пароли расшифровываются только здесь, в main-процессе, и живут в памяти
// сеанса до подтверждения. В renderer уходят лишь имена, логины и домены,
// поэтому предпросмотр не раскрывает секреты. Сеанс сгорает через 15 минут,
// при отмене, импорте и блокировке хранилища.
const crypto = require('node:crypto')
const path = require('node:path')
const firefox = require('./firefox')
const chromium = require('./chromium')
const csv = require('./csv')

const SESSION_TTL = 15 * 60 * 1000
const MAX_ITEMS = 5000

const sources = new Map()
const sessions = new Map()

// service грузим лениво: модуль импорта используется и в тестах без Electron
function service() {
  return require('../service')
}

function keyOf(host, username) {
  return String(host || '').toLowerCase() + '\u0000' + String(username || '').trim().toLowerCase()
}

// Тег, которым помечаются импортированные записи: имя браузера, а для CSV —
// «CSV». Так импорт не сваливается в общую кучу, и записи можно отфильтровать
// по источнику в списке тегов.
function tagFor(src) {
  if (!src) return 'Импорт'
  if (src.kind === 'csv') return 'CSV'
  return src.title || 'Импорт'
}

// Публичное описание источника — без путей к профилям браузера
function publicSource(s) {
  return {
    id: s.id,
    kind: s.kind,
    browser: s.browser,
    title: s.title,
    profile: s.profile,
    count: s.count,
    legacy: s.legacy || 0,
    appBound: s.appBound || 0,
    supported: !!s.supported,
    error: s.error || null,
    tag: tagFor(s),
  }
}

function prune() {
  const now = Date.now()
  for (const [id, s] of sessions) {
    if (now - s.at > SESSION_TTL) sessions.delete(id)
  }
}

// Найти источники: профили Firefox, профили Chromium-браузеров
function scan() {
  sources.clear()
  const list = []

  for (const p of firefox.profiles()) {
    const count = firefox.countLogins(p.dir)
    if (!count) continue
    const id = 'firefox:' + p.name
    const src = {
      id,
      kind: 'firefox',
      browser: 'firefox',
      title: 'Firefox',
      profile: p.name,
      count,
      supported: true,
      dir: p.dir,
    }
    sources.set(id, src)
    list.push(src)
  }

  for (const s of chromium.scan()) {
    sources.set(s.id, s)
    list.push(s)
  }

  // сначала доступные для импорта, затем по количеству записей
  list.sort((a, b) => Number(b.supported) - Number(a.supported) || b.count - a.count)
  return { ok: true, sources: list.map(publicSource) }
}

// Сформировать сеанс импорта: пометить дубликаты, сохранить пароли в памяти
async function buildSession(entries, source, extra = {}) {
  const svc = service()
  let existing = []
  try {
    existing = await svc.listItems(false)
  } catch {
    existing = []
  }
  const existingKeys = new Set(existing.map((i) => keyOf(csv.hostOf(i.url), i.username)))
  const seen = new Set()

  const items = []
  for (const e of entries.slice(0, MAX_ITEMS)) {
    const k = keyOf(e.host, e.username)
    const duplicate = existingKeys.has(k) || seen.has(k)
    seen.add(k)
    e.duplicate = duplicate
    items.push({
      name: e.name || e.host || 'Без названия',
      username: e.username || '',
      host: e.host || '',
      url: e.url || '',
      duplicate,
    })
  }

  const id = crypto.randomUUID()
  const tag = tagFor(source)
  sessions.set(id, { id, at: Date.now(), entries: entries.slice(0, MAX_ITEMS), source, tag })
  return {
    ok: true,
    sessionId: id,
    items,
    total: items.length,
    duplicates: items.filter((i) => i.duplicate).length,
    source: publicSource(source),
    tag,
    ...extra,
  }
}

async function preview(sourceId, opts = {}) {
  prune()
  const svc = service()
  if (svc.isLocked()) return { ok: false, error: 'Хранилище заблокировано' }

  const src = sources.get(String(sourceId || ''))
  if (!src) return { ok: false, error: 'Список источников устарел — найдите пароли заново' }

  let res
  if (src.kind === 'firefox') {
    res = firefox.read(src.dir, String(opts.password || ''))
  } else if (src.kind === 'chromium') {
    if (!src.supported) {
      return {
        ok: false,
        appBound: true,
        error: 'Браузер использует новую защиту паролей — их можно перенести только через экспорт в CSV',
      }
    }
    res = await chromium.read({ loginData: path.join(src.dir, 'Login Data') }, src.root)
  } else {
    return { ok: false, error: 'Неизвестный источник' }
  }

  if (!res || !res.ok) {
    if (res && res.needPassword) {
      return {
        ok: false,
        needPassword: true,
        source: publicSource(src),
        error: res.error || 'Профиль Firefox защищён мастер-паролем',
      }
    }
    return { ok: false, error: (res && res.error) || 'Не удалось прочитать пароли' }
  }
  if (!res.items || !res.items.length) return { ok: false, error: 'Сохранённых паролей не найдено' }

  return buildSession(res.items, src, {
    skipped: res.skipped || 0,
    skippedAppBound: res.skippedAppBound || 0,
    failed: res.failed || 0,
  })
}

// Выбрать CSV-файл в системном диалоге и сразу показать предпросмотр
async function previewCsv() {
  prune()
  const svc = service()
  if (svc.isLocked()) return { ok: false, error: 'Хранилище заблокировано' }
  const { dialog } = require('electron')
  let picked
  try {
    picked = await dialog.showOpenDialog({
      title: 'Выберите CSV-файл с паролями',
      properties: ['openFile'],
      filters: [
        { name: 'CSV', extensions: ['csv', 'txt'] },
        { name: 'Все файлы', extensions: ['*'] },
      ],
    })
  } catch (e) {
    return { ok: false, error: 'Не удалось открыть диалог: ' + (e && e.message ? e.message : e) }
  }
  if (!picked || picked.canceled || !picked.filePaths || !picked.filePaths[0]) {
    return { ok: false, canceled: true }
  }
  const file = picked.filePaths[0]
  const parsed = csv.parseFile(file)
  if (!parsed.ok) return parsed

  const src = {
    id: 'csv:' + path.basename(file),
    kind: 'csv',
    browser: 'csv',
    title: 'CSV-файл',
    profile: path.basename(file),
    count: parsed.items.length,
    supported: true,
  }
  return buildSession(parsed.items, src, { skipped: parsed.skipped || 0 })
}

async function commit(sessionId, opts = {}) {
  prune()
  const svc = service()
  if (svc.isLocked()) return { ok: false, error: 'Хранилище заблокировано' }

  const s = sessions.get(String(sessionId || ''))
  if (!s) return { ok: false, error: 'Импорт устарел — начните заново' }

  const skipDuplicates = opts.skipDuplicates !== false
  let created = 0
  let skipped = 0
  let failed = 0

  // тег источника — первым, чтобы сразу бросался в глаза в карточке записи
  const sourceTag = s.tag || 'Импорт'
  const mergeTags = (extra) => {
    const out = [sourceTag]
    for (const t of Array.isArray(extra) ? extra : []) {
      const v = String(t || '').trim()
      if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v)
    }
    return out.slice(0, 8)
  }

  for (const e of s.entries) {
    if (!e.password && !e.username) {
      skipped++
      continue
    }
    if (skipDuplicates && e.duplicate) {
      skipped++
      continue
    }
    try {
      await svc.createItem({
        name: e.name || e.host || 'Без названия',
        username: e.username || '',
        password: e.password || '',
        url: e.url || '',
        notes: e.notes || '',
        totpSecret: e.totp || '',
        tags: mergeTags(e.tags),
        favorite: false,
      })
      created++
    } catch {
      failed++
    }
  }

  sessions.delete(s.id)
  return { ok: true, created, skipped, failed, total: s.entries.length, tag: sourceTag }
}

function cancel(sessionId) {
  sessions.delete(String(sessionId || ''))
  return { ok: true }
}

// Блокировка хранилища: открытые пароли не должны оставаться в памяти
function clearSessions() {
  sessions.clear()
}

module.exports = { scan, preview, previewCsv, commit, cancel, clearSessions }