// Sentry Vault — страница настроек расширения.
// Хранит порт, ключ доступа и параметры поведения в chrome.storage.local.

const RT = typeof browser !== 'undefined' && browser.runtime ? browser : chrome
const DEFAULT_PORT = 47653

function callApi(obj, method, ...args) {
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (ok, v) => {
      if (done) return
      done = true
      ok ? resolve(v) : reject(v)
    }
    let ret
    try {
      ret = obj[method](...args)
    } catch (e) {
      finish(false, e)
      return
    }
    if (ret && typeof ret.then === 'function') {
      ret.then((r) => finish(true, r), (e) => finish(false, e))
      return
    }
    // Запасной путь для реализаций без промисов: операции идемпотентны.
    try {
      obj[method](...args, (res) => {
        const err = RT.runtime && RT.runtime.lastError
        if (err) finish(false, new Error(err.message))
        else finish(true, res)
      })
    } catch (e) {
      finish(false, e)
    }
  })
}

const storageGet = (keys) => callApi(RT.storage.local, 'get', keys)
const storageSet = (obj) => callApi(RT.storage.local, 'set', obj)

function send(msg) {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => {
      if (done) return
      done = true
      resolve(v || { ok: false })
    }
    let ret
    try {
      ret = RT.runtime.sendMessage(msg)
    } catch (e) {
      finish({ ok: false, error: String((e && e.message) || e) })
      return
    }
    if (ret && typeof ret.then === 'function') {
      ret.then(finish, (e) => finish({ ok: false, error: String((e && e.message) || e) }))
      return
    }
    finish({ ok: false, error: 'no-response' })
  })
}

const portEl = document.getElementById('port')
const tokenEl = document.getElementById('token')
const autoFillEl = document.getElementById('autoFill')
const savePromptsEl = document.getElementById('savePrompts')
const resultEl = document.getElementById('result')
const dotEl = document.getElementById('dot')
const statusTextEl = document.getElementById('statusText')

function setResult(kind, text) {
  if (!kind) {
    resultEl.className = ''
    resultEl.textContent = ''
    return
  }
  resultEl.className = 'result ' + kind
  resultEl.textContent = text
}

function setStatus(kind, text) {
  dotEl.className = 'dot ' + kind
  statusTextEl.textContent = text
}

async function load() {
  const c = (await storageGet(['port', 'token', 'autoFill', 'savePrompts'])) || {}
  portEl.value = Number(c.port) || DEFAULT_PORT
  tokenEl.value = typeof c.token === 'string' ? c.token : ''
  autoFillEl.checked = c.autoFill !== false
  savePromptsEl.checked = c.savePrompts !== false
  testConnection(false)
}

async function save() {
  const port = Math.min(65535, Math.max(1024, Number(portEl.value) || DEFAULT_PORT))
  const token = String(tokenEl.value || '').trim()
  try {
    await storageSet({
      port,
      token,
      autoFill: !!autoFillEl.checked,
      savePrompts: !!savePromptsEl.checked,
    })
  } catch (e) {
    setResult('err', 'Не удалось сохранить настройки: ' + String((e && e.message) || e))
    return
  }
  portEl.value = port
  setResult('ok', 'Настройки сохранены.')
  setTimeout(() => setResult(null), 2200)
  testConnection(true)
}

async function testConnection(verbose) {
  setStatus('', 'Проверяем…')
  const ping = await send({ type: 'sv:ping' })
  if (!ping.ok) {
    setStatus('bad', 'Приложение не запущено')
    if (verbose) setResult('err', 'Sentry Vault не отвечает. Запустите приложение на этом компьютере.')
    return
  }
  if (ping.locked) {
    setStatus('warn', 'Приложение запущено, хранилище заблокировано')
    if (verbose) setResult('warn', 'Приложение найдено. Разблокируйте хранилище, чтобы читать пароли.')
    return
  }
  // проверяем ключ на безобидном домене
  const r = await send({ type: 'sv:get-credentials', host: 'example.com' })
  if (r.ok) {
    setStatus('ok', 'Подключено (порт ' + ping.port + ')')
    if (verbose) setResult('ok', 'Связь установлена, ключ принят.')
    return
  }
  if (r.error === 'bad-token') {
    setStatus('warn', 'Ключ не принят')
    if (verbose) setResult('err', 'Ключ доступа неверный. Скопируйте актуальный ключ из приложения.')
    return
  }
  setStatus('warn', 'Приложение доступно, но ответило ошибкой')
  if (verbose) setResult('warn', 'Подключение есть, но проверить ключ не удалось: ' + (r.error || 'неизвестная ошибка'))
}

document.getElementById('saveBtn').addEventListener('click', save)
document.getElementById('testBtn').addEventListener('click', () => testConnection(true))

load()
