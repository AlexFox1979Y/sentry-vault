// Сборка браузерного расширения: из общего исходника делает две готовые
// папки — dist/chrome (Chrome, Edge, Яндекс) и dist/firefox (Firefox).
// Каждая папка самодостаточна: её можно загрузить как «распакованное расширение».
const fs = require('node:fs')
const path = require('node:path')

const ROOT = __dirname
const DIST = path.join(ROOT, 'dist')

const SHARED = ['src', 'icons']

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  fs.cpSync(src, dest, { recursive: true })
}

function buildOne(name, manifestFile) {
  const out = path.join(DIST, name)
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(out, { recursive: true })
  for (const item of SHARED) {
    copyDir(path.join(ROOT, item), path.join(out, item))
  }
  fs.copyFileSync(path.join(ROOT, manifestFile), path.join(out, 'manifest.json'))
  return out
}

const chrome = buildOne('chrome', 'manifest.chrome.json')
const firefox = buildOne('firefox', 'manifest.firefox.json')

const readme = `Sentry Vault — браузерное расширение автозаполнения
=====================================================

Готовые сборки:
  • chrome/   — Chrome, Edge, Яндекс.Браузер (одно семейство Chromium)
  • firefox/  — Mozilla Firefox

Как установить в Chrome / Edge / Яндекс:
  1. Откройте страницу управления расширениями:
       Chrome  — chrome://extensions
       Edge    — edge://extensions
       Яндекс  — browser://extensions
  2. Включите «Режим разработчика» (Developer mode).
  3. Нажмите «Загрузить распакованное расширение»
     и выберите папку chrome из этой папки.

Как установить в Firefox:
  1. Откройте about:debugging#/runtime/this-firefox
  2. «Загрузить временное дополнение…»
  3. Выберите файл firefox/manifest.json

После установки откройте настройки расширения,
вставьте «Ключ доступа» из приложения Sentry Vault
(Настройки → Автозаполнение в браузере) и сохраните.

Важно: приложение должно быть запущено, а хранилище — разблокировано.
Обмен идёт только по локальному каналу 127.0.0.1 и никуда не уходит.
`

fs.writeFileSync(path.join(DIST, 'README.txt'), readme, 'utf8')

console.log('browser-extension: собрано')
console.log('  ' + chrome)
console.log('  ' + firefox)
