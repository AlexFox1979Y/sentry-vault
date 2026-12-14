// Значок в системном трее.
//
// Трей нужен, чтобы приложение можно было держать открытым постоянно: окно
// закрывается в трей, а мост автозаполнения продолжает работать, пока
// приложение запущено. Из меню трея можно открыть окно, заблокировать
// хранилище, посмотреть «О программе» и выйти.
const { Tray, Menu, nativeImage, app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

let tray = null
let actions = null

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

function buildMenu() {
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

// create({ show, lock, settings, about, quit, isLocked, isVisible })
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
  buildMenu()

  // ЛКМ по значку — показать/скрыть окно, двойной клик — показать
  tray.on('click', () => actions.toggle())
  tray.on('double-click', () => actions.show())
  return tray
}

// Пересобрать меню (меняется состояние хранилища и видимость окна)
function refresh() {
  buildMenu()
}

function destroy() {
  if (tray) {
    tray.destroy()
    tray = null
  }
}

function exists() {
  return !!tray
}

module.exports = { create, refresh, destroy, exists }
