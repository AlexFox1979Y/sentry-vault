// Значок в системном трее.
//
// Трей нужен, чтобы приложение можно было держать открытым постоянно: окно
// закрывается в трей, а мост автозаполнения продолжает работать, пока
// приложение запущено. Из меню трея можно открыть окно, заблокировать
// хранилище, посмотреть «О программе» и выйти.
//
// На Windows системное меню трея (Menu.buildFromTemplate) всегда рисуется
// светлым в стиле ОС и не умеет тёмную тему. Поэтому своё меню показываем
// собственным маленьким прозрачным окном (tray-menu.html) — оно выглядит так
// же, как интерфейс приложения, и следует за акцентом темы. На других ОС
// остаётся нативное меню.
const { Tray, Menu, nativeImage, app, BrowserWindow, ipcMain, screen } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// Ширина окна меню с учётом полей под тень (сама карточка — 256 px)
const MENU_WIDTH = 276

let tray = null
let actions = null

// Своё меню (Windows)
let menuWin = null
let menuVisible = false
let menuRequested = false
let menuBound = false
let menuDestroying = false
let fallbackTimer = null

// Иконка для трея. Windows ждёт 16×16 (и 32×32 для HiDPI), поэтому берём
// крупный build/icon.png и уменьшаем — так на всех масштабах нет мыла.
function trayIcon() {
  const candidates = [
    // основной путь: electron/assets/icon.png попадает в app.asar рядом с кодом
    path.join(__dirname, '..', 'electron', 'assets', 'icon.png'),
    path.join(__dirname, 'assets', 'icon.png'),
    // запасные варианты: распакованные ресурсы и папка сборки (dev-режим)
    path.join(process.resourcesPath || '', 'build', 'icon.png'),
    path.join(__dirname, '..', '..', 'build', 'icon.png'),
  ]
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue
      const img = nativeImage.createFromPath(p)
      if (img.isEmpty()) {
        console.warn('tray: файл иконки пуст:', p)
        continue
      }
      return img.resize({ width: 16, height: 16, quality: 'best' })
    } catch (e) {
      console.warn('tray: ошибка чтения иконки', p, e && e.message)
    }
  }
  console.warn('tray: иконка не найдена, проверены пути:', candidates.join(' | '))
  return nativeImage.createEmpty()
}

// ---------------------------------------------------------------------------
// Нативное меню — запасной вариант для не-Windows
// ---------------------------------------------------------------------------
function buildNativeMenu() {
  if (!tray || !actions) return
  const locked = actions.isLocked()
  const visible = actions.isVisible()

  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: visible ? 'Открыть Sentry Vault' : 'Показать Sentry Vault',
        click: () => actions.show(),
      },
      { type: 'separator' },
      {
        label: locked ? 'Хранилище заблокировано' : 'Хранилище разблокировано',
        enabled: false,
      },
      {
        label: 'Заблокировать',
        enabled: !locked,
        click: () => actions.lock(),
      },
      { type: 'separator' },
      { label: 'Настройки', click: () => actions.settings() },
      { label: 'О программе', click: () => actions.about() },
      { type: 'separator' },
      { label: 'Выход', click: () => actions.quit() },
    ]),
  )
}

// ---------------------------------------------------------------------------
// Своё тематическое меню
// ---------------------------------------------------------------------------
function menuModel() {
  const locked = !!actions.isLocked()
  const visible = !!actions.isVisible()
  let accent = 'indigo'
  try {
    accent = (actions.accent && actions.accent()) || 'indigo'
  } catch {}
  return {
    accent,
    locked,
    visible,
    items: [
      {
        id: 'show',
        label: visible ? 'Открыть Sentry Vault' : 'Показать Sentry Vault',
        icon: 'window',
        action: 'show',
      },
      { sep: true },
      {
        id: 'lock',
        label: 'Заблокировать',
        icon: locked ? 'lock' : 'unlock',
        action: 'lock',
        disabled: locked,
      },
      { sep: true },
      { id: 'settings', label: 'Настройки', icon: 'settings', action: 'settings' },
      { id: 'about', label: 'О программе', icon: 'info', action: 'about' },
      { sep: true },
      { id: 'quit', label: 'Выход', icon: 'quit', action: 'quit', danger: true },
    ],
  }
}

function dispatch(action) {
  if (!actions) return
  switch (action) {
    case 'show':
      actions.show()
      break
    case 'lock':
      actions.lock()
      break
    case 'settings':
      actions.settings()
      break
    case 'about':
      actions.about()
      break
    case 'quit':
      actions.quit()
      break
  }
}

function bindMenuIpc() {
  if (menuBound) return
  menuBound = true

  ipcMain.on('tray:act', (e, action) => {
    if (!menuWin || e.sender !== menuWin.webContents) return
    hideMenu()
    if (!action || action === 'close') return
    // действие выполняем после того, как окно меню скрыто: так клик по
    // «Выход»/«Настройки» не оставляет висящего окна поверх интерфейса
    setImmediate(() => dispatch(String(action)))
  })

  // страница меню сообщает фактическую высоту карточки — по ней ставим окно
  // ровно над значком трея, без пустых полос
  ipcMain.on('tray:size', (e, h) => {
    if (!menuWin || e.sender !== menuWin.webContents) return
    const height = Math.round(Number(h) || 0)
    if (!menuRequested || height < 40) return
    placeAndShow(Math.max(80, Math.min(760, height)))
  })
}

function ensureMenuWindow() {
  if (menuWin && !menuWin.isDestroyed()) return menuWin
  bindMenuIpc()
  menuDestroying = false
  menuWin = new BrowserWindow({
    width: MENU_WIDTH,
    height: 320,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: true,
    title: 'sv-tray-menu',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'tray-menu.preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })
  try {
    menuWin.setAlwaysOnTop(true, 'pop-up-menu')
  } catch {}
  menuWin.setMenuBarVisibility(false)

  // клик мимо меню (в любое другое окно или на рабочий стол) — закрываем
  menuWin.on('blur', () => {
    if (menuVisible) hideMenu()
  })
  menuWin.on('close', (e) => {
    if (menuDestroying) return
    e.preventDefault()
    hideMenu()
  })
  menuWin.webContents.on('render-process-gone', () => {
    hideMenu()
  })

  menuWin.loadFile(path.join(__dirname, '..', 'tray-menu.html'))
  return menuWin
}

function placeAndShow(height) {
  if (!menuWin || menuWin.isDestroyed()) return
  clearTimeout(fallbackTimer)

  const W = MENU_WIDTH
  const H = height
  let trayBounds = { x: 0, y: 0, width: 0, height: 0 }
  try {
    trayBounds = tray.getBounds() || trayBounds
  } catch {}
  const point = trayBounds.width
    ? { x: trayBounds.x + trayBounds.width / 2, y: trayBounds.y + trayBounds.height / 2 }
    : screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(point)
  const wa = display.workArea

  let x
  let y
  if (trayBounds.width) {
    x = trayBounds.x + trayBounds.width / 2 - W / 2
    // значок ниже середины рабочей области (панель задач внизу) — меню над ним,
    // иначе (панель сверху/сбоку) — под ним
    if (trayBounds.y + trayBounds.height / 2 > wa.y + wa.height / 2) y = trayBounds.y - H + 6
    else y = trayBounds.y + trayBounds.height - 6
  } else {
    x = point.x - W / 2
    y = point.y - H / 2
  }
  x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - W - 4))
  y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - H - 4))

  menuWin.setBounds({ x: Math.round(x), y: Math.round(y), width: W, height: H })
  menuWin.show()
  menuWin.focus()
  menuVisible = true
}

function estimateHeight(model) {
  let h = 20 + 44 + 1
  for (const it of model.items) h += it.sep ? 11 : 36
  return h + 10
}

function showMenu() {
  if (!tray || !actions) return
  // открытое меню — это активность пользователя: не даём автоблокировке
  // сработать, пока человек выбирает пункт
  try {
    if (actions.touch) actions.touch()
  } catch {}
  const win = ensureMenuWindow()
  if (!win) return
  const model = menuModel()
  menuRequested = true
  menuVisible = false

  const send = () => {
    if (!menuWin || menuWin.isDestroyed() || !menuRequested) return
    menuWin.webContents.send('tray:model', model)
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()

  // страховка: если страница почему-то не прислала размер, показываем меню
  // с расчётной высотой, чтобы оно не осталось невидимым
  clearTimeout(fallbackTimer)
  fallbackTimer = setTimeout(() => {
    if (menuRequested && !menuVisible) placeAndShow(estimateHeight(model))
  }, 350)
}

function hideMenu() {
  menuRequested = false
  menuVisible = false
  clearTimeout(fallbackTimer)
  if (menuWin && !menuWin.isDestroyed() && menuWin.isVisible()) menuWin.hide()
}

// create({ show, lock, settings, about, quit, isLocked, isVisible, accent })
function create(opts) {
  if (tray) return tray
  actions = opts

  const icon = trayIcon()
  if (icon.isEmpty()) {
    // без иконки трей не создать — приложение продолжит работать как обычно
    console.warn('tray: иконка не найдена, значок в трее не создан')
    return null
  }

  tray = new Tray(icon)
  tray.setToolTip('Sentry Vault — менеджер паролей')

  if (process.platform === 'win32') {
    // своё меню по правому клику; ЛКМ — показать/скрыть окно
    bindMenuIpc()
    tray.on('right-click', () => (menuVisible ? hideMenu() : showMenu()))
  } else {
    buildNativeMenu()
  }

  // ЛКМ по значку — показать/скрыть окно, двойной клик — показать
  tray.on('click', () => actions.toggle())
  tray.on('double-click', () => actions.show())
  return tray
}

// Пересобрать меню (меняется состояние хранилища и видимость окна)
function refresh() {
  if (process.platform !== 'win32') {
    buildNativeMenu()
    return
  }
  // если меню открыто в момент смены состояния — просто закрываем его:
  // при следующем открытии оно соберётся с актуальными пунктами
  if (menuVisible) hideMenu()
}

function destroy() {
  hideMenu()
  menuDestroying = true
  if (menuWin && !menuWin.isDestroyed()) menuWin.destroy()
  menuWin = null
  if (tray) {
    tray.destroy()
    tray = null
  }
}

function exists() {
  return !!tray
}

function menuWindow() {
  return menuWin && !menuWin.isDestroyed() ? menuWin : null
}

module.exports = { create, refresh, destroy, exists, showMenu, hideMenu, menuWindow, isMenuVisible: () => menuVisible }
