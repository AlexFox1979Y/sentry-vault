// Sentry Vault — фоновый скрипт расширения.
//
// Работает и в Chrome/Edge/Яндекс (service worker, MV3), и в Firefox
// (event page, MV3). Общается с локальным мостом приложения по адресу
// 127.0.0.1:<порт>, передавая токен из настроек расширения.

const isFirefox = typeof browser !== 'undefined' && !!browser.runtime && !!browser.storage
const api = isFirefox ? browser : chrome

const DEFAULT_PORT = 47653
const PORT_SPAN = 8

// Универсальный вызов метода API: в Firefox и Chromium (MV3) методы
// возвращают промис. Колбэк оставляем только как запасной путь — операции
// с хранилищем идемпотентны, поэтому повторный вызов безопасен.
// obj[method](...) вызывается с правильным получателем — иначе Chromium
// бросает «Illegal invocation».
function callApi(obj, method, ...args) {
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (ok, value) => {
      if (done) return
      done = true
      if (ok) resolve(value)
      else reject(value)
    }
    let ret
    try {
      ret = obj[method](...args)
    } catch (e) {
      finish(false, e)
      return
    }
    if (ret && typeof ret.then === 'function') {
      ret.then((v) => finish(true, v), (e) => finish(false, e))
      return
    }
    try {
      obj[method](...args, (res) => {
        const err = api.runtime && api.runtime.lastError
        if (err) finish(false, new Error(err.message))
        else finish(true, res)
      })
    } catch (e) {
      finish(false, e)
    }
  })
}

const storageGet = (keys) => callApi(api.storage.local, 'get', keys)
const storageSet = (obj) => callApi(api.storage.local, 'set', obj)

async function getConfig() {
  const c = (await storageGet(['port', 'token', 'autoFill', 'savePrompts', 'svDebug'])) || {}
  return {
    port: Number(c.port) || DEFAULT_PORT,
    token: typeof c.token === 'string' ? c.token : '',
    autoFill: c.autoFill !== false,
    savePrompts: c.savePrompts !== false,
    debug: !!c.svDebug,
  }
}

// --- поиск запущенного приложения ---
let serverCache = { at: 0, srv: null }

async function findServer(force) {
  if (!force && serverCache.srv && Date.now() - serverCache.at < 4000) return serverCache.srv
  const cfg = await getConfig()
  const ports = []
  for (let i = 0; i < PORT_SPAN; i++) ports.push(cfg.port + i)
  for (let i = 0; i < PORT_SPAN; i++) ports.push(DEFAULT_PORT + i)
  const seen = new Set()
  let found = null
  for (const port of ports) {
    if (seen.has(port)) continue
    seen.add(port)
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/health`, { cache: 'no-store' })
      if (!r.ok) continue
      const j = await r.json()
      if (j && j.app === 'sentry-vault') {
        found = { port, health: j }
        break
      }
    } catch {}
  }
  serverCache = { at: Date.now(), srv: found }
  return found
}

async function apiFetch(path, options) {
  const srv = await findServer()
  if (!srv) return { ok: false, error: 'app-not-running' }
  const cfg = await getConfig()
  const headers = Object.assign({}, (options && options.headers) || {})
  if (cfg.token) headers['Authorization'] = 'Bearer ' + cfg.token
  let r
  try {
    r = await fetch(`http://127.0.0.1:${srv.port}${path}`, { ...(options || {}), headers, cache: 'no-store' })
  } catch (e) {
    return { ok: false, error: 'network' }
  }
  if (r.status === 401) return { ok: false, error: 'bad-token' }
  if (r.status === 423) return { ok: false, error: 'locked' }
  let body = null
  try {
    body = await r.json()
  } catch {}
  if (!r.ok) return { ok: false, error: (body && body.error) || 'http-' + r.status }
  return Object.assign({ ok: true }, body || {})
}

async function getCredentials(host) {
  if (!host) return { ok: false, error: 'no-host' }
  return apiFetch('/v1/credentials?host=' + encodeURIComponent(host))
}

// Подключение по ключу доступа. Ключ берётся из буфера обмена (в приложении
// он копируется одной кнопкой) или вводится вручную. Перед сохранением
// проверяем его на мосте, чтобы не запоминать заведомо неверный.
async function connect(rawToken) {
  const token = String(rawToken || '').trim()
  if (!token) return { ok: false, error: 'empty-token' }
  if (token.length < 32) return { ok: false, error: 'bad-format' }
  const srv = await findServer(true)
  if (!srv) return { ok: false, error: 'app-not-running' }
  let r
  try {
    r = await fetch(`http://127.0.0.1:${srv.port}/v1/credentials?host=example.com`, {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    })
  } catch {
    return { ok: false, error: 'network' }
  }
  if (r.status === 401) return { ok: false, error: 'bad-token' }
  if (!r.ok) return { ok: false, error: 'http-' + r.status }
  await storageSet({ token, port: srv.port })
  serverCache = { at: 0, srv: null }
  return { ok: true, port: srv.port }
}

async function saveCredential(payload) {
  const r = await apiFetch('/v1/credentials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  })
  // сохранение удалось — отложенное предложение больше не нужно
  if (r && r.ok) await storageSet({ pendingSave: null })
  return r
}

// Отложенное предложение «сохранить пароль»: сайт после входа часто
// переходит на другую страницу, поэтому запоминаем введённые данные,
// а следующая страница того же домена покажет окошко сохранения.
const PENDING_TTL = 3 * 60 * 1000

async function queueSave(payload) {
  if (!payload || !payload.host || !payload.password) return { ok: false }
  await storageSet({ pendingSave: { payload, at: Date.now() } })
  return { ok: true }
}

async function takePendingSave(host) {
  const c = (await storageGet(['pendingSave'])) || {}
  const p = c.pendingSave
  if (!p || !p.payload) return { ok: false }
  if (Date.now() - (p.at || 0) > PENDING_TTL) {
    await storageSet({ pendingSave: null })
    return { ok: false }
  }
  if (host && p.payload.host !== host) return { ok: false }
  await storageSet({ pendingSave: null })
  return { ok: true, payload: p.payload }
}

async function clearPendingSave() {
  await storageSet({ pendingSave: null })
  return { ok: true }
}

// --- маршрутизация сообщений ---
async function handleMessage(msg) {
  const type = msg && msg.type
  if (type === 'sv:get-credentials') return getCredentials(msg.host)
  if (type === 'sv:save-credential') return saveCredential(msg.payload)
  if (type === 'sv:queue-save') return queueSave(msg.payload)
  if (type === 'sv:take-pending-save') return takePendingSave(msg.host)
  if (type === 'sv:clear-pending-save') return clearPendingSave()
  if (type === 'sv:connect') return connect(msg.token)
  if (type === 'sv:get-config') {
    const cfg = await getConfig()
    return { ok: true, autoFill: cfg.autoFill, savePrompts: cfg.savePrompts, debug: cfg.debug, hasToken: !!cfg.token }
  }
  if (type === 'sv:ping') {
    const srv = await findServer(true)
    const cfg = await getConfig()
    if (!srv) return { ok: false, error: 'app-not-running', hasToken: !!cfg.token }
    return { ok: true, port: srv.port, locked: !!srv.health.locked, hasToken: !!cfg.token }
  }
  if (type === 'sv:open-options') {
    if (api.runtime.openOptionsPage) api.runtime.openOptionsPage()
    return { ok: true }
  }
  return { ok: false, error: 'unknown-message' }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg).then(
    (res) => sendResponse(res || { ok: false }),
    (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }),
  )
  return true
})

// сбрасываем кэш при изменении настроек
if (api.storage && api.storage.onChanged) {
  api.storage.onChanged.addListener(() => {
    serverCache = { at: 0, srv: null }
  })
}
