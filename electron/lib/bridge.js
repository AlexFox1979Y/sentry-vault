// Локальный HTTP-мост для браузерного расширения.
//
// Зачем: desktop-приложение не может само заполнять поля на чужих сайтах.
// Это умеет только расширение браузера. Расширение обращается к этому
// серверу по адресу 127.0.0.1:<порт>, получает логин/пароль для текущего
// домена и подставляет их в форму входа.
//
// Безопасность:
//   • сервер слушает ТОЛЬКО 127.0.0.1 (недоступен из сети);
//   • все запросы (кроме /v1/health) требуют токен из настроек приложения;
//   • CORS разрешён только для origin'ов браузерных расширений;
//   • учётные данные отдаются только когда хранилище разблокировано;
//   • защита от DNS-rebinding: Host обязан быть 127.0.0.1/localhost.
const http = require('node:http')
const crypto = require('node:crypto')
const settings = require('./settings')
const { extensionDir } = require('./extension-path')

const APP_NAME = 'sentry-vault'
const VERSION = '1'
const DEFAULT_PORT = 47653
const PORT_SPAN = 8
const MAX_BODY = 64 * 1024

let server = null
let actualPort = 0
let deps = null
// когда расширение последний раз обращалось к мосту (для подсказок в UI)
let lastExtensionSeenAt = Number((settings.read().browserApi || {}).lastSeen) || 0
let lastSeenSavedAt = 0

// Запоминаем факт обращения расширения в настройках (не чаще раза в минуту),
// чтобы статус «расширение подключено» переживал перезапуск приложения.
function noteExtensionSeen() {
  lastExtensionSeenAt = Date.now()
  if (Date.now() - lastSeenSavedAt < 60 * 1000) return
  lastSeenSavedAt = Date.now()
  try {
    settings.save({ browserApi: { lastSeen: lastExtensionSeenAt } })
  } catch {}
}

// Домены, для которых пользователь только что нажал «Открыть сайт».
// Расширение забирает их при загрузке страницы (одноразово, живёт 90 секунд).
const pendingFills = new Map()
const PENDING_TTL = 90 * 1000

function normalizeHost(input) {
  if (!input) return ''
  const s = String(input).trim()
  if (!s) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s
  try {
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return s.toLowerCase().replace(/^www\./, '').split('/')[0].split(':')[0]
  }
}

function markFill(input) {
  const host = normalizeHost(input)
  if (!host) return { ok: false }
  pendingFills.set(host, Date.now() + PENDING_TTL)
  return { ok: true, host }
}

function consumePending(host) {
  const now = Date.now()
  for (const [h, exp] of pendingFills) {
    if (exp < now) pendingFills.delete(h)
  }
  if (pendingFills.has(host)) {
    pendingFills.delete(host)
    return true
  }
  return false
}

// --- токен ---
function ensureToken() {
  const cur = settings.read().browserApi || {}
  if (cur.token && cur.token.length >= 32) return cur.token
  const token = crypto.randomBytes(24).toString('hex')
  settings.save({ browserApi: { token } })
  return token
}

function currentToken() {
  return (settings.read().browserApi || {}).token || ''
}

function regenerateToken() {
  const token = crypto.randomBytes(24).toString('hex')
  settings.save({ browserApi: { token } })
  return token
}

// --- CORS / origin ---
function isExtensionOrigin(origin) {
  if (!origin) return false
  return (
    /^chrome-extension:\/\//i.test(origin) ||
    /^moz-extension:\/\//i.test(origin) ||
    /^safari-web-extension:\/\//i.test(origin)
  )
}

function corsHeaders(origin) {
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    // X-SV-Client намеренно не разрешён в CORS: заголовок ставит только
    // Pipe Browser из главного процесса, расширения его отправить не смогут.
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (isExtensionOrigin(origin)) h['Access-Control-Allow-Origin'] = origin
  return h
}

// --- утилиты ---
function sendJson(res, status, body, origin) {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders(origin),
  })
  res.end(data)
}

function tokenValid(req) {
  const expected = currentToken()
  if (!expected) return false
  const auth = req.headers['authorization'] || ''
  const m = /^Bearer\s+(.+)$/i.exec(auth)
  if (!m) return false
  const got = Buffer.from(m[1].trim())
  const want = Buffer.from(expected)
  if (got.length !== want.length) return false
  try {
    return crypto.timingSafeEqual(got, want)
  } catch {
    return false
  }
}

// защита от DNS-rebinding: Host должен указывать на локальный адрес
function hostOk(req) {
  const host = String(req.headers['host'] || '').toLowerCase()
  const name = host.replace(/:\d+$/, '')
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]'
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('Слишком большой запрос'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('Некорректный JSON'))
      }
    })
    req.on('error', reject)
  })
}

// --- обработчик ---
async function onRequest(req, res) {
  const origin = req.headers['origin'] || ''
  // Подключённым клиентом считаем и расширение, и Pipe Browser (ранее SKBrowser): у него
  // автозаполнение встроено, каждый запрос он помечает X-SV-Client: skbrowser.
  const svClient = String(req.headers['x-sv-client'] || '').toLowerCase()
  if (isExtensionOrigin(origin) || svClient === 'skbrowser') noteExtensionSeen()

  if (!hostOk(req)) {
    return sendJson(res, 403, { ok: false, error: 'forbidden-host' }, origin)
  }

  // preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(origin))
    return res.end()
  }

  let url
  try {
    url = new URL(req.url, 'http://127.0.0.1')
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-url' }, origin)
  }

  // health — без токена, чтобы расширение могло найти приложение
  if (url.pathname === '/v1/health' && req.method === 'GET') {
    return sendJson(
      res,
      200,
      {
        ok: true,
        app: APP_NAME,
        version: VERSION,
        locked: deps ? deps.isLocked() : true,
        port: actualPort,
      },
      origin,
    )
  }

  // всё остальное — только расширениям и только с токеном
  if (origin && !isExtensionOrigin(origin)) {
    return sendJson(res, 403, { ok: false, error: 'forbidden-origin' }, origin)
  }
  if (!tokenValid(req)) {
    return sendJson(res, 401, { ok: false, error: 'bad-token' }, origin)
  }

  // GET /v1/credentials?host=example.com
  if (url.pathname === '/v1/credentials' && req.method === 'GET') {
    const host = String(url.searchParams.get('host') || '').trim()
    if (!host) return sendJson(res, 400, { ok: false, error: 'host-required' }, origin)
    try {
      // Коды 2FA отдаём только Pipe Browser: он присылает X-SV-Client: skbrowser.
      // Браузерные расширения (chrome-extension://) получают только логин
      // и пароль — так одноразовые коды не покидают приложение и не попадают
      // в другие браузеры.
      const r = await deps.getCredentials(host, { allowTotp: svClient === 'skbrowser' })
      if (r.locked) return sendJson(res, 423, { ok: false, locked: true }, origin)
      const fill = consumePending(normalizeHost(host))
      return sendJson(res, 200, { ok: true, locked: false, fill, items: r.items }, origin)
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: String(e && e.message ? e.message : e) }, origin)
    }
  }

  // POST /v1/credentials — сохранить логин/пароль, введённые на сайте
  if (url.pathname === '/v1/credentials' && req.method === 'POST') {
    let body
    try {
      body = await readBody(req)
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: String(e.message || e) }, origin)
    }
    try {
      const r = await deps.saveCredential(body || {})
      if (r.locked) return sendJson(res, 423, { ok: false, locked: true }, origin)
      if (r.ok === false) return sendJson(res, 400, { ok: false, error: r.error || 'save-failed' }, origin)
      return sendJson(res, 200, { ok: true, id: r.id }, origin)
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: String(e && e.message ? e.message : e) }, origin)
    }
  }

  return sendJson(res, 404, { ok: false, error: 'not-found' }, origin)
}

// --- запуск/остановка ---
function tryListen(port) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      onRequest(req, res).catch((e) => {
        try {
          sendJson(res, 500, { ok: false, error: String(e && e.message ? e.message : e) }, '')
        } catch {}
      })
    })
    s.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') resolve({ ok: false })
      else resolve({ ok: false, error: String(err && err.message ? err.message : err) })
    })
    s.listen(port, '127.0.0.1', () => resolve({ ok: true, server: s, port }))
  })
}

async function start(d) {
  deps = d
  if (server) return { ok: true, port: actualPort }
  ensureToken()
  const preferred = Number((settings.read().browserApi || {}).port) || DEFAULT_PORT
  const candidates = []
  for (let i = 0; i < PORT_SPAN; i++) candidates.push(preferred + i)
  for (let i = 0; i < PORT_SPAN; i++) candidates.push(DEFAULT_PORT + i)

  const seen = new Set()
  for (const p of candidates) {
    if (seen.has(p)) continue
    seen.add(p)
    const r = await tryListen(p)
    if (r.ok) {
      server = r.server
      actualPort = r.port
      if (p !== preferred) settings.save({ browserApi: { port: p } })
      // аккуратно закрываем при выходе
      server.on('close', () => {
        server = null
        actualPort = 0
      })
      return { ok: true, port: actualPort }
    }
  }
  return { ok: false, error: 'Не удалось занять локальный порт' }
}

function stop() {
  if (server) {
    try {
      server.close()
    } catch {}
    server = null
    actualPort = 0
  }
}

function info() {
  return {
    running: !!server,
    port: actualPort || (settings.read().browserApi || {}).port || DEFAULT_PORT,
    token: currentToken(),
    enabled: (settings.read().browserApi || {}).enabled !== false,
    extensionSeen: lastExtensionSeenAt > 0,
  }
}

// Установлено ли расширение: считаем, что да, если оно когда-либо
// обращалось к мосту за последние 30 дней.
function extensionSeen() {
  if (!lastExtensionSeenAt) return false
  return Date.now() - lastExtensionSeenAt < 30 * 24 * 3600 * 1000
}

async function openExtensionFolder() {
  try {
    const { shell } = require('electron')
    const src = extensionDir()
    if (!src) return { ok: false, error: 'Папка расширения не найдена' }
    const err = await shell.openPath(src)
    if (err) return { ok: false, error: String(err) }
    return { ok: true, path: src }
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) }
  }
}

module.exports = {
  start,
  stop,
  info,
  regenerateToken,
  ensureToken,
  markFill,
  openExtensionFolder,
  extensionSeen,
  extensionDir,
}
