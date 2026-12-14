// Sentry Vault — content script.
// • Находит форму входа и подставляет логин/пароль из приложения.
// • Показывает выбор, если для сайта сохранено несколько записей.
// • Предлагает сохранить логин/пароль, введённые вручную.
//
// Работает в изолированном мире расширения; общается с фоном через runtime.

;(() => {
  if (window.__svContentLoaded) return
  window.__svContentLoaded = true

  const RT = typeof browser !== 'undefined' && browser.runtime ? browser : chrome
  // Отладка включается флагом svDebug в хранилище расширения
  let DEBUG = false
  const log = (...a) => {
    if (DEBUG) console.log('[sv]', ...a)
  }

  // Отправка сообщения фону.
  // Firefox и Chromium (MV3, 102+) возвращают промис — используем только его,
  // чтобы не отправить одно и то же сообщение дважды (колбэк + промис).
  function send(msg) {
    return new Promise((resolve) => {
      let done = false
      const finish = (v) => {
        if (done) return
        done = true
        log('send', msg.type, v)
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

  // ---------------------------------------------------------------- утилиты
  const filledValues = new Set()
  const shownSaveKeys = new Set()
  let picker = null
  let savePanel = null
  let autoFillDone = false
  let scanTimer = null
  let attempts = 0

  function visible(el) {
    if (!el || !el.isConnected) return false
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0
  }

  function passwordFields() {
    return Array.from(document.querySelectorAll('input[type="password"]')).filter(visible)
  }

  function usernameFieldFor(pw) {
    const scope = pw.closest('form') || document
    const inputs = Array.from(scope.querySelectorAll('input')).filter((el) => {
      const t = (el.getAttribute('type') || 'text').toLowerCase()
      if (['password', 'hidden', 'checkbox', 'radio', 'submit', 'button', 'file', 'image'].includes(t)) return false
      if (el.disabled || el.readOnly) return false
      return visible(el)
    })
    if (!inputs.length) return null
    const before = inputs.filter((el) => el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING)
    const pool = before.length ? before : inputs
    const score = (el) => {
      let s = 0
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase()
      if (ac.includes('username')) s += 100
      if (ac.includes('email')) s += 80
      const hay = ((el.id || '') + ' ' + (el.name || '') + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase()
      if (/user|login|email|mail|phone|tel|account/.test(hay)) s += 50
      const t = (el.getAttribute('type') || '').toLowerCase()
      if (t === 'email') s += 40
      if (t === 'tel') s += 10
      return s
    }
    pool.sort((a, b) => score(b) - score(a))
    return pool[0] || null
  }

  function setValue(el, value) {
    if (!el) return
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'value')
    if (desc && desc.set) desc.set.call(el, value)
    else el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }

  // ---------------------------------------------------------------- заполнение
  function fill(item, force) {
    try {
      const pws = passwordFields()
      if (!pws.length || !item) return false
      let ok = false
      for (const pw of pws) {
        if (pw.value && !force) continue
        const user = usernameFieldFor(pw)
        if (user && (!user.value || force) && item.username) setValue(user, item.username)
        if (item.password) {
          setValue(pw, item.password)
          filledValues.add(item.password)
          ok = true
        }
      }
      if (ok) autoFillDone = true
      return ok
    } catch (e) {
      log('fill error', String((e && e.message) || e))
      return false
    }
  }

  // ---------------------------------------------------------------- UI (shadow DOM)
  const CSS = `
    :host { all: initial; }
    .sv-card {
      font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: #121828; color: #e2e8f0; border: 1px solid rgba(255,255,255,.12);
      border-radius: 12px; box-shadow: 0 18px 48px -12px rgba(0,0,0,.7);
      width: 280px; overflow: hidden; color-scheme: dark;
    }
    .sv-head { display:flex; align-items:center; gap:8px; padding:10px 12px; border-bottom:1px solid rgba(255,255,255,.08); }
    .sv-logo { width:18px; height:18px; border-radius:5px; background:linear-gradient(135deg,#6366f1,#8b5cf6); }
    .sv-title { font-weight:700; font-size:12px; letter-spacing:.02em; flex:1; }
    .sv-x { background:none; border:0; color:#94a3b8; cursor:pointer; font-size:16px; line-height:1; padding:2px 4px; border-radius:6px; }
    .sv-x:hover { background:rgba(255,255,255,.08); color:#fff; }
    .sv-list { max-height:240px; overflow-y:auto; padding:6px; }
    .sv-item { display:block; width:100%; text-align:left; background:none; border:0; border-radius:8px; padding:8px 10px; cursor:pointer; color:#e2e8f0; }
    .sv-item:hover { background:rgba(99,102,241,.18); }
    .sv-name { font-weight:600; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .sv-user { font-size:11px; color:#94a3b8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .sv-body { padding:12px; }
    .sv-hint { font-size:11px; color:#94a3b8; margin-bottom:10px; word-break:break-all; }
    .sv-row { display:flex; gap:8px; }
    .sv-btn { flex:1; border:0; border-radius:8px; padding:8px 10px; font-size:12px; font-weight:600; cursor:pointer; }
    .sv-ok { background:linear-gradient(135deg,#6366f1,#8b5cf6); color:#fff; }
    .sv-no { background:rgba(255,255,255,.06); color:#cbd5e1; }
    .sv-btn:hover { filter:brightness(1.1); }
    .sv-status { font-size:11px; margin-top:8px; color:#a5b4fc; }
  `

  function makePanel() {
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;z-index:2147483647;top:12px;right:12px;'
    const root = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = CSS
    root.appendChild(style)
    const card = document.createElement('div')
    card.className = 'sv-card'
    root.appendChild(card)
    ;(document.body || document.documentElement).appendChild(host)
    return { host, card }
  }

  function panelHead(card, titleText, onClose) {
    const head = document.createElement('div')
    head.className = 'sv-head'
    const logo = document.createElement('div')
    logo.className = 'sv-logo'
    const title = document.createElement('div')
    title.className = 'sv-title'
    title.textContent = titleText
    const x = document.createElement('button')
    x.className = 'sv-x'
    x.textContent = '×'
    x.title = 'Закрыть'
    x.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    })
    head.append(logo, title, x)
    card.appendChild(head)
    return head
  }

  function closePicker() {
    if (picker) {
      picker.host.remove()
      picker = null
    }
  }

  function showPicker(items) {
    if (picker || !items || !items.length) return
    picker = makePanel()
    panelHead(picker.card, 'Sentry Vault', closePicker)
    const list = document.createElement('div')
    list.className = 'sv-list'
    for (const it of items) {
      const b = document.createElement('button')
      b.className = 'sv-item'
      const n = document.createElement('div')
      n.className = 'sv-name'
      n.textContent = it.name || it.host || 'Запись'
      const u = document.createElement('div')
      u.className = 'sv-user'
      u.textContent = it.username || 'без логина'
      b.append(n, u)
      b.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        fill(it, true)
        closePicker()
      })
      list.appendChild(b)
    }
    picker.card.appendChild(list)
  }

  function closeSavePanel() {
    if (savePanel) {
      savePanel.host.remove()
      savePanel = null
    }
  }

  // Короткая подсказка, если расширение не подключено к приложению:
  // без неё «Открыть сайт» выглядит как будто ничего не произошло.
  let hintPanel = null
  let hintShown = false

  function closeHint() {
    if (hintPanel) {
      hintPanel.host.remove()
      hintPanel = null
    }
  }

  function showHint(text) {
    if (hintShown) return
    hintShown = true
    hintPanel = makePanel()
    panelHead(hintPanel.card, 'Sentry Vault', closeHint)
    const body = document.createElement('div')
    body.className = 'sv-body'
    const t = document.createElement('div')
    t.className = 'sv-hint'
    t.textContent = text
    body.appendChild(t)
    hintPanel.card.appendChild(body)
    setTimeout(closeHint, 12000)
  }

  function showSavePrompt(payload) {
    if (savePanel) return
    savePanel = makePanel()
    panelHead(savePanel.card, 'Сохранить пароль?', closeSavePanel)
    const body = document.createElement('div')
    body.className = 'sv-body'
    const hint = document.createElement('div')
    hint.className = 'sv-hint'
    hint.textContent = (payload.username ? payload.username + ' · ' : '') + (payload.host || location.hostname)
    const row = document.createElement('div')
    row.className = 'sv-row'
    const yes = document.createElement('button')
    yes.className = 'sv-btn sv-ok'
    yes.textContent = 'Сохранить'
    const no = document.createElement('button')
    no.className = 'sv-btn sv-no'
    no.textContent = 'Не сейчас'
    const status = document.createElement('div')
    status.className = 'sv-status'

    yes.addEventListener('click', async (e) => {
      e.preventDefault()
      e.stopPropagation()
      yes.disabled = true
      yes.textContent = 'Сохраняем…'
      const res = await send({ type: 'sv:save-credential', payload })
      if (res && res.ok) {
        status.textContent = res.updated ? 'Пароль обновлён в Sentry Vault' : 'Сохранено в Sentry Vault'
        setTimeout(closeSavePanel, 900)
      } else {
        yes.disabled = false
        yes.textContent = 'Сохранить'
        status.textContent =
          res && res.error === 'locked'
            ? 'Хранилище заблокировано — откройте приложение'
            : res && res.error === 'app-not-running'
              ? 'Приложение Sentry Vault не запущено'
              : 'Не удалось сохранить'
      }    })
    no.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      send({ type: 'sv:clear-pending-save' })
      closeSavePanel()
    })

    row.append(yes, no)
    body.append(hint, row, status)
    savePanel.card.appendChild(body)
  }

  // ---------------------------------------------------------------- поиск данных
  async function scan() {
    if (autoFillDone) return
    const pws = passwordFields()
    if (!pws.length) return
    const host = location.hostname
    if (!host) return
    const res = await send({ type: 'sv:get-credentials', host })
    log('scan', host, res && res.ok, res && (res.items || []).length)
    if (!res || !res.ok) {
      if (res && res.error === 'bad-token') {
        showHint('Расширение не подключено: нажмите значок Sentry Vault на панели браузера и вставьте ключ доступа из приложения.')
      }
      return
    }
    const items = res.items || []
    if (!items.length) return

    // явный запрос «Открыть сайт» из приложения — заполняем сразу
    if (res.fill) {
      if (items.length === 1) fill(items[0], true)
      else showPicker(items)
      return
    }
    // авто-заполнение по настройке расширения
    const cfg = await send({ type: 'sv:get-config' })
    if (!cfg || cfg.autoFill === false) return
    if (items.length === 1) fill(items[0])
    else if (!autoFillDone) showPicker(items)
  }

  function scheduleScan() {
    if (autoFillDone) return
    clearTimeout(scanTimer)
    scanTimer = setTimeout(() => {
      attempts++
      scan().catch((e) => log('scan error', String((e && e.message) || e)))
      if (attempts < 12 && !autoFillDone) scheduleScan()
    }, attempts === 0 ? 250 : 900)
  }

  // ---------------------------------------------------------------- сохранение
  function collectLogin() {
    const pws = passwordFields()
    if (pws.length !== 1) return null
    const pw = pws[0]
    if (!pw.value) return null
    if (filledValues.has(pw.value)) return null
    const user = usernameFieldFor(pw)
    const username = user && user.value ? user.value.trim() : ''
    return { host: location.hostname, url: location.href, name: location.hostname, username, password: pw.value }
  }

  async function maybeOfferSave() {
    const data = collectLogin()
    if (!data) return
    const cfg = await send({ type: 'sv:get-config' })
    if (cfg && cfg.savePrompts === false) return
    const key = data.host + '|' + data.username + '|' + data.password
    if (shownSaveKeys.has(key)) return
    shownSaveKeys.add(key)
    // запоминаем в фоне на случай перехода на другую страницу
    await send({ type: 'sv:queue-save', payload: data })
    showSavePrompt(data)
  }

  document.addEventListener(
    'submit',
    (e) => {
      if (e.target instanceof HTMLFormElement) setTimeout(maybeOfferSave, 50)
    },
    true,
  )

  document.addEventListener(
    'click',
    (e) => {
      const el = e.target
      if (!el || !el.closest) return
      const btn = el.closest('button, input[type="submit"], [role="button"]')
      if (!btn) return
      const text = (btn.textContent || btn.value || '').toLowerCase()
      const isSubmit = (btn.getAttribute('type') || '').toLowerCase() === 'submit'
      const looksLogin = /войти|вход|login|log ?in|sign ?in|submit|продолжить|далее|next/.test(text)
      if (isSubmit || looksLogin) setTimeout(maybeOfferSave, 80)
    },
    true,
  )

  // ---------------------------------------------------------------- сообщения из popup
  RT.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return
    if (msg.type === 'sv:page-info') {
      sendResponse({ ok: true, host: location.hostname, url: location.href })
      return
    }
    if (msg.type === 'sv:fill') {
      const ok = fill(msg.item, true)
      sendResponse({ ok })
      return
    }
  })

  // ---------------------------------------------------------------- старт
  async function init() {
    try {
      const cfg = await send({ type: 'sv:get-config' })
      if (cfg && cfg.debug) DEBUG = true
    } catch {}

    // если на прошлой странице пользователь входил — предложим сохранить здесь
    try {
      const pending = await send({ type: 'sv:take-pending-save', host: location.hostname })
      if (pending && pending.ok && pending.payload) {
        showSavePrompt(pending.payload)
      }
    } catch {}

    scheduleScan()

    const obs = new MutationObserver(() => {
      if (!autoFillDone) scheduleScan()
    })
    try {
      obs.observe(document.documentElement, { childList: true, subtree: true })
    } catch {}
    setTimeout(() => {
      try {
        obs.disconnect()
      } catch {}
    }, 20000)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true })
  } else {
    init()
  }
})()
