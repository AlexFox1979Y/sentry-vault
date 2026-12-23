// Sentry Vault — Electron main process
const { app, BrowserWindow, ipcMain, clipboard, powerMonitor, safeStorage, dialog } = require('electron')
const path = require('node:path')

// Графика: включаем аппаратное ускорение (гладкая отрисовка, сглаживание краёв).
// GPU-песочницу отключаем — иначе в RDP/VM GPU-процесс не стартует (error_code=18).
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('disable-gpu-sandbox')
// В RDP/VM sandbox-хелпер renderer не порождается ("launch-failed").
// Главная изоляция сохраняется через contextIsolation + отсутствие nodeIntegration.
app.commandLine.appendSwitch('no-sandbox')
// Программный рендеринг — ТОЛЬКО по явному запросу (SV_SOFTWARE=1, серверы/CI без GPU).
if (process.env.SV_SOFTWARE === '1') {
  app.disableHardwareAcceleration()
}
// Тестовая/переносимая точка профиля (используется UI-тестом и диагностикой).
if (process.env.SV_USERDATA) app.setPath('userData', process.env.SV_USERDATA)

// Один экземпляр: второй запуск просто показывает уже открытое окно.
// Иначе в трее появлялись бы две иконки, а мост занимал порт дважды.
const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    // окно могло быть свёрнуто в трей — показываем его
    if (typeof showWindow === 'function') showWindow()
  })
}

const settings = require('./lib/settings')
const db = require('./lib/db')
const vault = require('./lib/vault')
const service = require('./lib/service')
const sync = require('./lib/sync')
const clipboardSvc = require('./lib/clipboard')
const bridge = require('./lib/bridge')
const browsers = require('./lib/browsers')
const importer = require('./lib/import')
const tray = require('./lib/tray')
const updater = require('./lib/updater')
const profile = require('./lib/profile')
const sqlite = require('./lib/sqlite')

let mainWindow = null
// true, когда пользователь действительно выходит (из меню трея или ОС),
// а не просто закрывает окно — иначе выход превращался бы в сворачивание
let quitting = false

const isDev = !!process.env.VITE_DEV_SERVER_URL || !!process.env.ELECTRON_DEV

function windowIcon() {
  try {
    const fs = require('node:fs')
    // иконка лежит рядом с кодом (electron/assets): папка build/ — это
    // buildResources electron-builder, в собранное приложение она не попадает
    const p = path.join(__dirname, 'assets', 'icon.png')
    return fs.existsSync(p) ? p : undefined
  } catch {
    return undefined
  }
}

function showWindow(screen) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    if (screen) sendScreenWhenReady(screen)
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  if (screen) mainWindow.webContents.send('app:navigate', screen)
  tray.refresh()
}

// экран запоминаем до готовности renderer: после перезапуска окно ещё грузится
let pendingScreen = null
function sendScreenWhenReady(screen) {
  pendingScreen = screen
  if (!mainWindow) return
  mainWindow.webContents.once('did-finish-load', () => {
    if (pendingScreen && mainWindow) mainWindow.webContents.send('app:navigate', pendingScreen)
    pendingScreen = null
  })
}

function hideWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  service.lockSession()
  mainWindow.hide()
  tray.refresh()
}

function toggleWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    showWindow()
    return
  }
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) hideWindow()
  else showWindow()
}

function quitApp() {
  requestQuit()
}

// Профиль «Чужой ПК»: при выходе стираем локальную базу, файл подключения и
// сам профиль. Удалённое хранилище (MySQL) остаётся нетронутым — ключ и записи
// там, мастер-пароль знает только пользователь.
function wipeGuestData() {
  try {
    service.lockSession()
  } catch {}
  // сначала закрываем локальную базу синхронно: иначе Windows не даст удалить файл
  try {
    sqlite.disconnect()
  } catch {}
  try {
    db.disconnect().catch(() => {})
  } catch {}
  const p = profile.current()
  if (p) {
    profile.remove(p.id)
    console.log('profile: данные «Чужой ПК» удалены')
  }
}

// Тематические диалоги main → renderer.
//
// Вместо системных окон Windows (светлых и чужих по стилю) main просит
// renderer показать модальное окно в теме приложения и ждёт ответ по id.
// Если окно ещё не загрузилось или недоступно — откатываемся на нативный
// диалог, чтобы подтверждение никогда не потерялось.
let dialogSeq = 0
const pendingAsks = new Map()

function askNative(opts) {
  return new Promise((resolve) => {
    const box = {
      type: opts.danger || opts.tone === 'danger' || opts.tone === 'warning' ? 'warning' : 'info',
      title: opts.title || 'Sentry Vault',
      message: opts.message || opts.title || '',
      detail: opts.detail || '',
      buttons: opts.kind === 'alert' ? [opts.confirmLabel || 'Понятно'] : [opts.confirmLabel || 'OK', opts.cancelLabel || 'Отмена'],
      defaultId: 0,
      cancelId: opts.kind === 'alert' ? 0 : 1,
      noLink: true,
    }
    const p = mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, box)
      : dialog.showMessageBox(box)
    p.then((r) => resolve(r.response === 0)).catch(() => resolve(false))
  })
}

function askWindow(opts) {
  const ready = mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()
  if (!ready) return askNative(opts)
  return new Promise((resolve) => {
    const id = ++dialogSeq
    pendingAsks.set(id, resolve)
    // если окно свёрнуто в трей — показываем, иначе пользователь не увидит вопрос
    if (!mainWindow.isVisible()) showWindow()
    mainWindow.webContents.send('dialog:request', {
      id,
      kind: opts.kind === 'alert' ? 'alert' : 'confirm',
      tone: opts.tone || 'info',
      title: opts.title || '',
      message: opts.message || '',
      detail: opts.detail || '',
      confirmLabel: opts.confirmLabel || '',
      cancelLabel: opts.cancelLabel || '',
      danger: !!opts.danger,
    })
  })
}

ipcMain.on('dialog:respond', (_e, id, ok) => {
  const resolve = pendingAsks.get(id)
  if (!resolve) return
  pendingAsks.delete(id)
  resolve(!!ok)
})

// окно закрылось, пока вопрос был на экране — считаем это отменой
function cancelPendingAsks() {
  for (const resolve of pendingAsks.values()) resolve(false)
  pendingAsks.clear()
}

// Единая точка выхода: гость спрашивает подтверждение и стирает данные.
let quitAsking = false
async function requestQuit(opts = {}) {
  if (quitting) {
    app.quit()
    return { ok: true }
  }
  if (profile.isGuest()) {
    if (!opts.silent) {
      if (quitAsking) return { ok: false, cancelled: true }
      quitAsking = true
      let ok = false
      try {
        ok = await askWindow({
          kind: 'confirm',
          tone: 'warning',
          danger: true,
          title: 'Режим «Чужой ПК»',
          message: 'Локальные данные будут удалены',
          detail:
            'При выходе будут стёрты локальная база, настройки подключения и профиль этого сеанса.\n' +
            'Записи в удалённой базе (MySQL) останутся на месте.',
          confirmLabel: 'Выйти и удалить',
          cancelLabel: 'Отмена',
        })
      } finally {
        quitAsking = false
      }
      if (!ok) return { ok: false, cancelled: true }
    }
    wipeGuestData()
  }
  quitting = true
  app.quit()
  return { ok: true }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    show: false,
    frame: false,
    icon: windowIcon(),
    backgroundColor: '#070a13',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // диагностика: ошибки/консоль рендерера дублируются в stdout
  mainWindow.webContents.on('console-message', (_e, _l, message, line, sourceId) => {
    console.log(`[renderer] ${message} (${sourceId || '?'}:${line})`)
  })
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error(`[renderer] did-fail-load ${code}: ${desc}`)
  })
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[renderer] gone: ${details.reason}`)
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized', false))
  mainWindow.on('closed', () => {
    service.lockSession()
    cancelPendingAsks()
    mainWindow = null
    tray.refresh()
  })

  // Закрытие окна сворачивает приложение в трей, чтобы мост автозаполнения
  // продолжал работать. Полный выход — «Выход» в меню трея.
  mainWindow.on('close', (e) => {
    if (quitting) return
    // «Чужой ПК»: держать такой профиль в трее нельзя — закрытие = выход
    if (profile.isGuest()) {
      e.preventDefault()
      requestQuit()
      return
    }
    // без значка в трее окно некуда скрывать — закрываемся как обычно
    if (!tray.exists()) return
    if (!settings.read().app.closeToTray) return
    e.preventDefault()
    hideWindow()
  })

  mainWindow.on('show', () => tray.refresh())
  mainWindow.on('hide', () => tray.refresh())

  // блокировка при сворачивании окна (опция известна в main)
  mainWindow.on('minimize', () => {
    if (settings.read().app.lockOnMini || false) service.lockSession()
  })
  mainWindow.on('blur', () => {
    // меню трея — отдельное окно: пока оно открыто, окно приложения
    // «теряет фокус» штатно, и блокировать из-за этого нельзя
    if (tray.isMenuVisible()) return
    if (settings.read().app.lockOnBlur) service.lockSession()
  })
}

function sendToWindow(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data)
  }
}

service.setNotifier((channel) => {
  // при блокировке расшифрованные для импорта пароли должны исчезнуть из памяти
  if (channel === 'session:locked') importer.clearSessions()
  sendToWindow(channel)
  // в трее меняется пункт «Заблокировать» и подпись состояния
  tray.refresh()
})

sync.setNotifier((channel, data) => {
  sendToWindow(channel, data)
})

// --- IPC ---
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    return fn(e, ...args)
  })
}

// DB / состояние
handle('app:getState', async () => ({ ...(await service.getState()), profile: profile.info() }))

handle('db:test', async (_e, config) => {
  try {
    // если поле пароля пусто, но пароль сохранён — проверяем с сохранённым
    if (!config.password) {
      const prev = settings.read().db
      if (prev.password) config = { ...config, password: prev.password }
    }
    const r = await db.connect({ ...config, mode: config.mode || 'mysql' })
    await db.disconnect()
    return { ok: true, message: 'Соединение успешно' }
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) }
  }
})

handle('db:connect', async (_e, config) => {
  const r = await service.connect({ ...config, mode: config.mode || 'mysql' })
  if (r.ok && mainWindow) mainWindow.webContents.send('db:changed', { mode: db.mode(), firstRun: r.firstRun })
  return r
})

handle('db:useDemo', async () => {
  const r = await service.connect({ mode: 'demo' })
  if (r.ok && mainWindow) mainWindow.webContents.send('db:changed', { mode: 'demo', firstRun: r.firstRun })
  return r
})

handle('db:disconnect', async () => {
  await service.disconnect()
  service.lockSession()
  return { ok: true }
})

// ---------------------------------------------------------------------------
// Профили (локальные хранилища) и режим «Чужой ПК»
// ---------------------------------------------------------------------------
handle('profile:info', () => profile.info())

handle('profile:create', async (_e, opts) => {
  // новый профиль = новые локальные данные, поэтому текущее соединение закрываем
  await service.disconnect()
  service.lockSession()
  service.clearError()
  const p = profile.create({ name: (opts && opts.name) || '', guest: !!(opts && opts.guest) })
  sendToWindow('app:profileChanged')
  return { ok: true, profile: p }
})

handle('profile:switch', async (_e, id) => {
  if (!id) return { ok: false, error: 'Профиль не указан' }
  if (id === profile.currentId()) return { ok: true, same: true }
  await service.disconnect()
  service.lockSession()
  service.clearError()
  const r = profile.setActive(id)
  if (!r.ok) return r
  // подключаемся по настройкам выбранного профиля (если они есть)
  if (settings.exists()) {
    try {
      await service.bootConnect()
    } catch {}
  }
  sendToWindow('app:profileChanged')
  return { ok: true }
})

handle('profile:rename', (_e, name, id) => profile.rename(id || null, name))

// Включение/выключение режима «Чужой ПК» для активного профиля
handle('profile:setGuest', (_e, guest) => {
  const r = profile.setGuest(null, !!guest)
  sendToWindow('app:profileChanged')
  return r
})

// Удаление профиля вместе с локальными данными
handle('profile:remove', async (_e, id) => {
  const target = id || profile.currentId()
  if (!target) return { ok: false, error: 'Нет активного профиля' }
  const wasActive = target === profile.currentId()
  if (wasActive) {
    await service.disconnect()
    service.lockSession()
    service.clearError()
    try {
      sqlite.disconnect()
    } catch {}
  }
  const r = profile.remove(target)
  if (wasActive) {
    if (settings.exists()) {
      try {
        await service.bootConnect()
      } catch {}
    }
  }
  sendToWindow('app:profileChanged')
  return r
})

// Стирание локальных данных активного профиля: кэш SQLite, демо-данные и
// (по умолчанию) файл подключения с DPAPI-блобом пароля. Удалённая база цела.
handle('profile:wipeLocal', async (_e, opts) => {
  await service.disconnect()
  service.lockSession()
  service.clearError()
  try {
    sqlite.disconnect()
  } catch {}
  const r = profile.wipeLocal(profile.currentId(), { keep: (opts && opts.keep) || [] })
  // если стёрли настройки подключения — соединения больше нет
  if (!settings.exists()) {
    try {
      await db.disconnect()
    } catch {}
  }
  sendToWindow('app:profileChanged')
  return r
})

// Кнопка «Выход» из интерфейса: в режиме «Чужой ПК» спросит и удалит данные
handle('app:quit-with-wipe', () => requestQuit())

// Синхронизация
handle('sync:now', () => service.syncNow())
handle('sync:status', () => service.syncStatus())

// Локальный мост для браузерного расширения
handle('bridge:info', () => ({ ...bridge.info(), locked: service.isLocked() }))
handle('bridge:regenerateToken', () => {
  const token = bridge.regenerateToken()
  return { ok: true, token }
})
handle('bridge:openExtensionFolder', () => bridge.openExtensionFolder())
// Установка расширения: список браузеров и кнопка «установить»
handle('bridge:browsers', () => browsers.list())
// Кнопка «установить» в настройках. После запуска браузера возвращаем фокус
// приложению: окно с шагами должно быть видно сразу (иначе оно остаётся позади
// только что открытого браузера, и пользователь не понимает, что делать).
handle('bridge:installExtension', async (_e, id) => {
  const result = await browsers.install(String(id || ''))
  if (result && result.ok) {
    try {
      mainWindow.show()
      mainWindow.focus()
    } catch {}
  }
  return result
})
handle('bridge:openBrowserFolder', (_e, id) => browsers.openFolder(String(id || '')))

// «Открыть сайт»: помечаем домен, чтобы расширение сразу заполнило форму,
// и открываем сайт — в браузере по умолчанию или в выбранном.
handle('shell:openAndFill', (_e, rawUrl, browserId) => {
  try {
    const u = new URL(String(rawUrl))
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false }
    const r = browsers.openWith(browserId || 'default', u.toString())
    if (!r.ok) return r
    bridge.markFill(u.hostname)
    return { ...r, host: u.hostname, extensionSeen: bridge.extensionSeen() }
  } catch {
    return { ok: false }
  }
})

// Сессия
handle('vault:initialize', async (_e, master) => {
  if (!master || master.length < 8) return { ok: false, message: 'Мастер-пароль должен быть не короче 8 символов' }
  return service.initializeVault(master)
})

handle('vault:unlock', async (_e, master) => {
  const r = await service.unlockWith(master || '')
  if (r.ok && mainWindow) mainWindow.webContents.send('session:unlocked')
  return r
})

handle('vault:lock', () => {
  service.lockSession()
  return { ok: true }
})

handle('vault:changeMaster', (_e, current, next) => {
  return service.changeMaster(current || '', next || '')
})

// Записи
handle('vault:list', (_e, includeDeleted) => service.listItems(!!includeDeleted))
handle('vault:get', (_e, id) => service.getItem(id))
handle('vault:create', (_e, payload) => service.createItem(payload || {}))
handle('vault:update', (_e, id, payload) => service.updateItem(id, payload || {}))
handle('vault:toggleFavorite', (_e, id) => service.toggleFavorite(id))
handle('vault:trash', (_e, id) => service.trashItem(id))
handle('vault:restore', (_e, id) => service.restoreItem(id))
handle('vault:purge', (_e, id) => service.purgeItem(id))
// проставить тег записям, у которых его нет
handle('vault:fillTags', (_e, tag) => service.fillEmptyTags(tag))

// Импорт паролей из браузеров и CSV.
// Пароли расшифровываются в main-процессе и в renderer не передаются:
// предпросмотр содержит только имена, логины и домены.
handle('import:scan', () => importer.scan())
handle('import:preview', (_e, sourceId, opts) => importer.preview(sourceId, opts || {}))
handle('import:previewCsv', () => importer.previewCsv())
handle('import:commit', (_e, sessionId, opts) => importer.commit(sessionId, opts || {}))
handle('import:cancel', (_e, sessionId) => importer.cancel(sessionId))

// Буфер обмена
handle('clipboard:copy', (_e, { text, clearSeconds }) => {
  const seconds = Number.isFinite(clearSeconds) ? clearSeconds : settings.read().app.bufferClearSec
  return clipboardSvc.copy(String(text), { clearSeconds: seconds })
})
handle('clipboard:clear', () => {
  clipboardSvc.clearNow()
  return { ok: true }
})

// Настройки
handle('settings:get', () => settings.read().app)
handle('settings:saveApp', (_e, patch) => {
  const cur = settings.read()
  settings.save({ app: { ...cur.app, ...patch } })
  if (patch.timeoutMin !== undefined) service.scheduleAutoLock()
  return settings.read().app
})

// Активность пользователя — сбрасывает таймер автоблокировки
handle('activity:ping', () => {
  service.bumpActivity()
  return true
})

// dev-инструмент: скриншот окна (для проверки UI из консоли/UI-теста)
handle('dev:screenshot', async (_e, name) => {
  if (!mainWindow) return { ok: false }
  const image = await mainWindow.webContents.capturePage()
  const fs = require('node:fs')
  const dir = process.env.SV_SHOTDIR || require('node:os').tmpdir()
  const safe = (name || 'sv-screenshot').replace(/[^\w-]/g, '_')
  const out = path.join(dir, safe + '.png')
  fs.writeFileSync(out, image.toPNG())
  return { ok: true, file: out }
})

// Открытие внешних ссылок (только http/https)
handle('shell:openExternal', (_e, url) => {
  try {
    const u = new URL(String(url))
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const { shell } = require('electron')
      shell.openExternal(u.toString())
    }
  } catch {
    /* игнорируем невалидный URL */
  }
  return { ok: true }
})

// Окно
handle('window:minimize', () => mainWindow && mainWindow.minimize())
handle('window:maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  }
})
handle('window:close', () => {
  service.lockSession()
  mainWindow && mainWindow.close()
})
// свернуть в трей (кнопка в интерфейсе и настройка «Закрывать в трей»)
handle('window:hideToTray', () => {
  hideWindow()
  return { ok: true }
})
// «О программе» из интерфейса — просто показать окно и открыть диалог
handle('app:about', () => {
  sendToWindow('app:about')
  return { ok: true }
})
handle('app:quit', () => {
  quitApp()
  return { ok: true }
})

// Обновления
handle('update:state', () => updater.getState())
handle('update:info', () => updater.info())
handle('update:check', () => updater.check(false))
handle('update:install', () => updater.install())

// --- Защита сеанса на уровне ОС ---
powerMonitor.on('suspend', () => service.lockSession())
powerMonitor.on('lock-screen', () => service.lockSession())
powerMonitor.on('shutdown', () => {
  clipboardSvc.clearNow()
  service.lockSession()
})

app.whenReady().then(async () => {
  // второй экземпляр уже завершается — окно и трей ему не нужны
  if (!singleInstance) return
  // профили: перенос данных старой версии, удаление «чужого ПК» от прошлого запуска
  try {
    profile.init()
  } catch (e) {
    console.error('profile init failed:', e && e.message)
  }
  // подключаемся при старте, только если пользователь уже выбирал источник
  if (settings.exists()) {
    try {
      await service.bootConnect()
    } catch {
      // ок — renderer предложит настроить подключение
    }
  }
  createWindow()

  // значок в трее: окно закрывается в трей, мост продолжает работать
  tray.create({
    isLocked: () => service.isLocked(),
    isVisible: () => !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
    // акцент темы — чтобы меню трея было в цвет интерфейса
    accent: () => {
      try {
        return settings.read().app.accent || 'indigo'
      } catch {
        return 'indigo'
      }
    },
    show: () => showWindow(),
    toggle: () => toggleWindow(),
    lock: () => service.lockSession(),
    touch: () => service.bumpActivity(),
    settings: () => showWindow('settings'),
    about: () => {
      showWindow()
      sendToWindow('app:about')
    },
    quit: () => quitApp(),
  })
  console.log('tray created:', tray.exists())
  // флаг для диагностических прогонов (SV_FLOW)
  global.__svTray = tray.exists()

  // автообновление: тихая проверка после старта, только в собранном приложении
  updater.init({
    send: (channel, data) => sendToWindow(channel, data),
    isQuitting: () => quitting,
    ask: (opts) => askWindow(opts),
  })

  // локальный HTTP-мост для автозаполнения в браузере
  try {
    const b = await bridge.start({
      getCredentials: (host, opts) => service.findCredentialsForHost(host, opts),
      saveCredential: (payload) => service.saveCredentialFromBrowser(payload),
      isLocked: () => service.isLocked(),
    })
    if (b.ok) console.log('Browser bridge: http://127.0.0.1:' + b.port)
    else console.warn('Browser bridge не запущен:', b.error)
  } catch (e) {
    console.error('Browser bridge start failed:', e)
  }

  if (process.env.SV_AUTOSHOT) {
    scheduleAutoShot()
  }
  if (process.env.SV_UITEST) {
    require('../scripts/uitest.cjs').run({ getWindow: () => mainWindow, service, app, path })
  }
  if (process.env.SV_FLOW) {
    try {
      require(process.env.SV_FLOW).run({ getWindow: () => mainWindow, service, app, path, profile, settings, db, vault, tray, ask: askWindow })
    } catch (e) {
      console.error('SV_FLOW error:', e)
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// авто-скриншот для проверки UI из консоли (SV_AUTOSHOT=1 [SV_MASTER=…])
function scheduleAutoShot() {
  const master = process.env.SV_MASTER
  setTimeout(async () => {
    try {
      if (master && !service.isLocked()) {
        const r = await service.unlockWith(master)
        if (r.ok && mainWindow) mainWindow.webContents.send('session:unlocked')
      } else if (master && service.isLocked()) {
        const r = await service.unlockWith(master)
        if (r.ok && mainWindow) mainWindow.webContents.send('session:unlocked')
      }
    } catch (e) {
      console.error('AUTOSHOT unlock error:', e)
    }
    setTimeout(async () => {
      try {
        const image = await mainWindow.webContents.capturePage()
        const fs = require('node:fs')
        const out = path.join(__dirname, '..', 'autoshot.png')
        fs.writeFileSync(out, image.toPNG())
        console.log('AUTOSHOT saved to', out)
      } catch (e) {
        console.error('AUTOSHOT fail', e)
      }
      setTimeout(() => app.quit(), 400)
    }, parseInt(process.env.SV_WAIT || '5200', 10))
  }, 1800)
}

app.on('window-all-closed', () => {
  service.lockSession()
  // при включённом трее окно не закрывается, а скрывается — сюда не попадаем.
  // Если пользователь отключил «Закрывать в трей», ведём себя как обычное приложение.
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  // выход по инициативе ОС (завершение работы) — без диалога, но с очисткой
  if (profile.isGuest() && !quitting) {
    quitting = true
    wipeGuestData()
  }
  quitting = true
  bridge.stop()
  tray.destroy()
})

// Защита: не даём открывать вложенные (нежелательные) окна
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})
