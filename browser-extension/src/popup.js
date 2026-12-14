// Sentry Vault — всплывающее окно расширения.
// Показывает записи для текущего сайта и позволяет подставить их в форму.

const RT = typeof browser !== 'undefined' && browser.runtime ? browser : chrome

// Отправка сообщения фону/вкладке. В Firefox и Chromium (MV3) эти методы
// возвращают промис — используем его, чтобы не дублировать вызовы.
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

function sendToTab(tabId, msg) {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => {
      if (done) return
      done = true
      resolve(v || { ok: false })
    }
    let ret
    try {
      ret = RT.tabs.sendMessage(tabId, msg)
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

function el(tag, cls, text) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}

const statusDot = document.getElementById('dot')
const statusText = document.getElementById('statusText')
const hostEl = document.getElementById('host')
const listEl = document.getElementById('list')
const noteEl = document.getElementById('note')
const connectEl = document.getElementById('connect')
const connectBtn = document.getElementById('connectBtn')
const connectStatus = document.getElementById('connectStatus')
const tokenInput = document.getElementById('tokenInput')

let activeTab = null

function setStatus(kind, text) {
  statusDot.className = 'dot ' + kind
  statusText.textContent = text
}

async function getActiveTab() {
  try {
    // В Firefox и Chromium (MV3) tabs.query возвращает промис.
    let tabs
    try {
      tabs = await RT.tabs.query({ active: true, currentWindow: true })
    } catch {
      tabs = await new Promise((resolve) => {
        RT.tabs.query({ active: true, currentWindow: true }, (res) => resolve(res || []))
      })
    }
    return tabs && tabs[0] ? tabs[0] : null
  } catch {
    return null
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function showEmpty(title, hint) {
  listEl.innerHTML = ''
  const box = el('div', 'empty')
  box.append(el('div', 'big', title))
  if (hint) box.append(el('div', null, hint))
  listEl.appendChild(box)
}

async function fillItem(item) {
  if (!activeTab || !activeTab.id) return
  const res = await sendToTab(activeTab.id, { type: 'sv:fill', item })
  if (!res || !res.ok) {
    showNote('Не удалось найти поле пароля на этой странице. Обновите страницу и попробуйте снова.')
    return
  }
  window.close()
}

function showNote(text) {
  noteEl.hidden = false
  noteEl.textContent = text
}

function renderItems(items) {
  listEl.innerHTML = ''
  for (const it of items) {
    const row = el('div', 'item')
    const meta = el('div', 'meta')
    meta.append(el('div', 'name', it.name || it.host || 'Запись'))
    meta.append(el('div', 'user', it.username || 'без логина'))
    const btn = el('button', 'fill', 'Заполнить')
    btn.addEventListener('click', () => fillItem(it))
    row.append(meta, btn)
    listEl.appendChild(row)
  }
}

async function refresh() {
  noteEl.hidden = true
  listEl.innerHTML = ''
  showConnect(false)
  activeTab = await getActiveTab()
  const host = activeTab && activeTab.url ? hostOf(activeTab.url) : ''

  if (!host || !/^https?:/i.test(activeTab.url || '')) {
    hostEl.textContent = 'Автозаполнение доступно только на обычных сайтах'
    setStatus('warn', '—')
    showEmpty('Эта страница не поддерживается', 'Откройте сайт со входом (http/https).')
    return
  }

  hostEl.innerHTML = ''
  hostEl.append(document.createTextNode('Сайт: '))
  hostEl.append(el('b', null, host))

  setStatus('', '…')
  const ping = await send({ type: 'sv:ping' })
  if (!ping.ok) {
    setStatus('bad', 'Закрыто')
    showEmpty('Sentry Vault не запущен', 'Запустите приложение на этом компьютере и разблокируйте хранилище.')
    return
  }
  if (ping.locked) {
    setStatus('warn', 'Заблокировано')
    showEmpty('Хранилище заблокировано', 'Откройте Sentry Vault и введите мастер-пароль.')
    return
  }

  // Ключ ещё не добавлен — сразу предлагаем подключиться.
  if (!ping.hasToken) {
    setStatus('warn', 'Нет ключа')
    showEmpty('Расширение не подключено', 'Вставьте ключ доступа из приложения — блок ниже.')
    showConnect(true)
    return
  }

  setStatus('ok', 'Подключено')

  const res = await send({ type: 'sv:get-credentials', host })
  if (!res.ok) {
    if (res.error === 'bad-token') {
      setStatus('warn', 'Нет ключа')
      showEmpty('Ключ не подошёл', 'Вставьте актуальный ключ доступа из приложения.')
      showConnect(true)
    } else if (res.error === 'locked') {
      setStatus('warn', 'Заблокировано')
      showEmpty('Хранилище заблокировано', 'Откройте Sentry Vault и введите мастер-пароль.')
      return
    } else {
      setStatus('bad', 'Ошибка')
      showEmpty('Не удалось получить данные', 'Проверьте, что приложение запущено.')
      return
    }
    return
  }

  const items = res.items || []
  if (!items.length) {
    showEmpty('Нет записей для этого сайта', 'Сохраните логин и пароль в Sentry Vault — они появятся здесь.')
    return
  }
  renderItems(items)
}

// --- подключение по ключу доступа ---
function showConnect(show) {
  connectEl.hidden = !show
  if (show) {
    connectStatus.className = 'cs'
    connectStatus.textContent = ''
  }
}

function connectMessage(kind, text) {
  connectStatus.className = 'cs ' + (kind || '')
  connectStatus.textContent = text
}

async function readClipboard() {
  try {
    if (!navigator.clipboard || !navigator.clipboard.readText) return ''
    return String((await navigator.clipboard.readText()) || '').trim()
  } catch {
    return ''
  }
}

async function doConnect() {
  connectBtn.disabled = true
  connectMessage('', 'Проверяем…')
  let token = String(tokenInput.value || '').trim()
  if (!token) token = await readClipboard()
  if (!token) {
    connectBtn.disabled = false
    connectMessage('err', 'Поле пустое, а в буфере обмена нет ключа. Скопируйте ключ в приложении.')
    return
  }
  const r = await send({ type: 'sv:connect', token })
  connectBtn.disabled = false
  if (r && r.ok) {
    connectMessage('ok', 'Ключ принят, подключено.')
    tokenInput.value = ''
    setTimeout(refresh, 500)
    return
  }
  const err = (r && r.error) || 'unknown'
  if (err === 'bad-token') connectMessage('err', 'Ключ не подошёл. Скопируйте актуальный в настройках приложения.')
  else if (err === 'bad-format') connectMessage('err', 'Это не похоже на ключ доступа. Скопируйте его из приложения.')
  else if (err === 'app-not-running') connectMessage('err', 'Приложение Sentry Vault не запущено.')
  else if (err === 'network') connectMessage('err', 'Не удалось связаться с приложением.')
  else connectMessage('err', 'Не удалось подключиться: ' + err)
}

document.getElementById('refreshBtn').addEventListener('click', refresh)
document.getElementById('settingsBtn').addEventListener('click', () => {
  if (RT.runtime.openOptionsPage) RT.runtime.openOptionsPage()
})
connectBtn.addEventListener('click', doConnect)
tokenInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doConnect()
})

refresh()
