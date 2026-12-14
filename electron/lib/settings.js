// Локальное хранилище настроек приложения (путь и DB-конфиг).
// Пароль БД шифруется через Electron safeStorage (DPAPI на Windows).
const { app, safeStorage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const profile = require('./profile')

// Настройки живут внутри активного профиля: у каждого хранилища свой набор
// (подключение к базе, пароль в DPAPI-блобе). Если профиля ещё нет — создаём
// «Основное» при первом сохранении, чтобы не потерять конфиг.
function FILE() {
  let id = profile.currentId()
  if (!id) {
    const created = profile.create({ name: 'Основное' })
    id = created.id
  }
  return path.join(profile.dataDir(id), 'settings.json')
}

const DEFAULTS = {
  db: {
    mode: 'sqlite', // 'sqlite' | 'mysql' | 'sync' | 'demo'
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: '',
    database: 'sentry_vault',
    ssl: false,
  },
  app: {
    theme: 'dark', // dark | light | system
    accent: 'indigo', // палитра (индиго, эмеральд, циан, роза, янтарь, фиолет, сланец)
    timeoutMin: 5, // авто-блокировка, минуты (0 - отключено)
    bufferClearSec: 30, // авто-очистка буфера, сек
    hidePasswordsByDefault: true,
    lockOnBlur: false,
    compactList: false,
    // закрытие окна сворачивает приложение в трей: мост автозаполнения
    // продолжает работать, пока приложение запущено
    closeToTray: true,
    // в каком браузере открывать сайт кнопкой «Открыть сайт»:
    // 'default' — системный по умолчанию, иначе id из lib/browsers.js
    openBrowser: 'default',
  },
  browserApi: {
    enabled: true,
    port: 47653,
    token: '',
    lastSeen: 0,
  },
}

function exists() {
  return fs.existsSync(FILE())
}

// Приводит распарсенный JSON к полному виду: умолчания + сохранённые поля
// и расшифровка пароля БД из blob (DPAPI).
function normalize(parsed) {
  const out = JSON.parse(JSON.stringify(DEFAULTS))
  if (parsed.db) out.db = { ...out.db, ...parsed.db }
  if (parsed.app) out.app = { ...out.app, ...parsed.app }
  if (parsed.browserApi) out.browserApi = { ...out.browserApi, ...parsed.browserApi }
  if (out.db.password && parsed.blob) {
    try {
      out.db.password = safeStorage.decryptString(Buffer.from(parsed.blob, 'base64'))
    } catch {
      out.db.password = ''
    }
  } else if (parsed.blob) {
    try {
      const dec = safeStorage.decryptString(Buffer.from(parsed.blob, 'base64'))
      if (dec) out.db.password = dec
    } catch {
      out.db.password = ''
    }
  }
  return out
}

function parseFile(file) {
  // Убираем BOM и пробелы: некоторые редакторы/скрипты пишут файл с BOM,
  // из-за чего JSON.parse падал и настройки молча сбрасывались на умолчания
  // (терялся конфиг БД и ключ моста).
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim()
  if (!raw) return null
  return JSON.parse(raw)
}

function read() {
  try {
    if (!fs.existsSync(FILE())) return JSON.parse(JSON.stringify(DEFAULTS))
    const parsed = parseFile(FILE())
    return parsed ? normalize(parsed) : JSON.parse(JSON.stringify(DEFAULTS))
  } catch {
    return readBackup() || JSON.parse(JSON.stringify(DEFAULTS))
  }
}

// Резервная копия настроек: пишется перед каждой перезаписью. Если основной
// файл повреждён, возвращаем её — иначе следующее сохранение затёрло бы
// конфиг БД и ключ моста умолчаниями.
const BACKUP = () => FILE() + '.bak'

function readBackup() {
  try {
    const parsed = parseFile(BACKUP())
    return parsed ? normalize(parsed) : null
  } catch {
    return null
  }
}

function save(next) {
  // Глубокое слияние с текущим состоянием: сохраняем и db, и app по отдельности.
  // Раньше здесь было {...DEFAULTS, ...next} — и вызов с одним {db} затирал
  // настройки оформления, а с одним {app} — конфиг БД (потеря данных).
  const cur = read()
  const merged = {
    ...cur,
    ...next,
    db: { ...cur.db, ...((next && next.db) || {}) },
    app: { ...cur.app, ...((next && next.app) || {}) },
    browserApi: { ...(cur.browserApi || {}), ...((next && next.browserApi) || {}) },
  }
  const payload = JSON.parse(JSON.stringify(merged))
  // Пароль не пишем в открытом виде — только в blob (DPAPI).
  // Прежний blob сохраняем, если новый пароль не задан: safeStorage недоступен
  // до app-ready, и ранний save() иначе стирал сохранённый пароль к MySQL.
  const prevBlob = (() => {
    try {
      const raw = JSON.parse(fs.readFileSync(FILE(), 'utf8'))
      return typeof raw.blob === 'string' ? raw.blob : ''
    } catch {
      return ''
    }
  })()
  delete payload.blob
  if (payload.db && payload.db.password) {
    try {
      const enc = safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(payload.db.password)
        : Buffer.from(payload.db.password, 'utf8')
      payload.blob = Buffer.isBuffer(enc) ? enc.toString('base64') : ''
      payload.db.password = ''
    } catch {
      payload.blob = ''
      payload.db.password = ''
    }
  } else if (payload.db) {
    payload.db.password = ''
    if (prevBlob) payload.blob = prevBlob
  }
  fs.mkdirSync(path.dirname(FILE()), { recursive: true })
  // атомарная запись: сначала .tmp, затем бэкап текущего файла и замена.
  // Так обрыв питания не оставит обрезанный settings.json.
  const tmp = FILE() + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8')
  try {
    if (fs.existsSync(FILE())) fs.copyFileSync(FILE(), BACKUP())
  } catch {}
  try {
    fs.renameSync(tmp, FILE())
  } catch {
    // запасной путь (например, файл занят антивирусом)
    fs.writeFileSync(FILE(), JSON.stringify(payload, null, 2), 'utf8')
    try {
      fs.unlinkSync(tmp)
    } catch {}
  }
}

function updateDraft(patch) {
  const cur = read()
  const next = {
    ...cur,
    app: { ...cur.app, ...(patch.app || {}) },
    db: { ...cur.db, ...(patch.db || {}) },
  }
  // не сохраняем пароль в открытом виде в draft
  const saved = JSON.parse(JSON.stringify(next))
  if (saved.db.password) {
    delete saved.db.password
  }
  return saved
}

module.exports = { read, save, updateDraft, DEFAULTS, exists }
