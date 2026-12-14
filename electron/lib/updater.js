// Автообновление через GitHub Releases (electron-updater).
//
// Проверка идёт тихо после старта; при наличии новой версии файл скачивается
// в фоне, а установка происходит по кнопке в «О программе» или при выходе.
// В dev-режиме (npm start / electron .) обновление невозможно — там нет
// latest.yml рядом с исполняемым файлом, поэтому модуль сразу отвечает
// «только для установленной версии».
const { app, dialog } = require('electron')
const path = require('node:path')

let inited = false
let send = () => {}
let isQuitting = () => false
// ask — показать сообщение в окне приложения (тематический диалог из main)
let ask = null
let updater = null

// Состояние для интерфейса. Наружу отдаём простые поля, без объектов updater.
let state = {
  status: 'idle', // idle | checking | available | none | downloading | ready | error | unsupported
  currentVersion: '',
  version: null,
  percent: 0,
  error: null,
  releaseNotes: null,
}

function currentVersion() {
  return app.getVersion()
}

function push(patch) {
  state = { ...state, ...patch, currentVersion: currentVersion() }
  send('update:status', state)
  return state
}

function loadUpdater() {
  if (updater) return updater
  try {
    updater = require('electron-updater').autoUpdater
  } catch (e) {
    updater = null
  }
  return updater
}

function init(opts) {
  if (inited) return
  inited = true
  send = (opts && opts.send) || send
  isQuitting = (opts && opts.isQuitting) || isQuitting
  ask = (opts && opts.ask) || null
  state.currentVersion = currentVersion()

  const au = loadUpdater()
  if (!au) return

  // Скачиваем сразу и без вопросов: пользователь увидит прогресс в «О программе»,
  // а установка произойдёт по кнопке или при выходе.
  au.autoDownload = true
  au.autoInstallOnAppQuit = true
  au.allowPrerelease = false
  // канал обновлений: stable (теги вида v0.1.1)
  au.channel = 'latest'

  au.on('checking-for-update', () => push({ status: 'checking', error: null }))
  au.on('update-available', (info) =>
    push({ status: 'available', version: info && info.version, releaseNotes: notesOf(info) }),
  )
  au.on('update-not-available', () => push({ status: 'none', version: null }))
  au.on('download-progress', (p) =>
    push({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(p && p.percent ? p.percent : 0))) }),
  )
  au.on('update-downloaded', (info) => push({ status: 'ready', version: info && info.version, percent: 100 }))
  au.on('error', (err) =>
    push({ status: 'error', error: (err && err.message) || 'Не удалось проверить обновления' }),
  )

  // Тихая проверка через 12 секунд после старта: не мешаем запуску и не
  // дёргаем сеть, если человек сразу закрыл окно в трей.
  if (app.isPackaged) {
    setTimeout(() => {
      check(true).catch(() => {})
    }, 12000)
  }
}

function notesOf(info) {
  if (!info) return null
  const n = info.releaseNotes
  if (!n) return null
  if (typeof n === 'string') return n
  if (Array.isArray(n)) return n.map((x) => x && x.note).filter(Boolean).join('\n\n')
  return null
}

async function check(silent) {
  if (!app.isPackaged) {
    return push({ status: 'unsupported', error: 'Обновления работают только в установленной версии' })
  }
  const au = loadUpdater()
  if (!au) return push({ status: 'unsupported', error: 'Модуль обновлений не установлен' })
  try {
    push({ status: 'checking', error: null })
    const r = await au.checkForUpdates()
    return r ? state : state
  } catch (e) {
    const msg = (e && e.message) || 'Не удалось проверить обновления'
    push({ status: 'error', error: msg })
    if (!silent) {
      const opts = {
        kind: 'alert',
        tone: 'warning',
        title: 'Обновление',
        message: 'Не удалось проверить обновления',
        detail: msg,
        confirmLabel: 'Понятно',
      }
      // в окне приложения — тематический диалог, без окна — системный
      if (ask) ask(opts)
      else
        dialog.showMessageBox({
          type: 'warning',
          title: opts.title,
          message: opts.message,
          detail: opts.detail,
        })
    }
    return state
  }
}

// Поставить уже скачанное обновление и перезапустить приложение
function install() {
  const au = loadUpdater()
  if (!au) return { ok: false, error: 'Модуль обновлений не установлен' }
  if (state.status !== 'ready') return { ok: false, error: 'Обновление ещё не скачано' }
  setImmediate(() => {
    try {
      au.quitAndInstall(false, true)
    } catch {
      // если не удалось — установка произойдёт при следующем выходе
    }
  })
  return { ok: true }
}

function getState() {
  return { ...state, currentVersion: currentVersion(), packaged: app.isPackaged }
}

// Ссылки для «О программе» (не хранятся в renderer, чтобы не расходились)
function info() {
  return {
    version: currentVersion(),
    packaged: app.isPackaged,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
  }
}

module.exports = { init, check, install, getState, info, currentVersion }
