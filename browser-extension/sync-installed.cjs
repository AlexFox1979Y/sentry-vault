// Копирует собранное расширение туда, где его реально читают,
// не дожидаясь полной пересборки установщика:
//   • release/win-unpacked  — распакованная сборка electron-builder
//   • %LOCALAPPDATA%\Programs\SentryVault — уже установленное приложение
//
// Запуск: автоматически после `npm run build` (postbuild)
// и после `npm run sign`. Папки, которых нет, пропускаются.
const fs = require('node:fs')
const path = require('node:path')

const EXT = __dirname
const DIST = path.join(EXT, 'dist')
const SIGNED = path.join(EXT, 'firefox-signed', 'sentry-vault.xpi')

function destinations() {
  const list = [
    path.join(EXT, '..', 'release', 'win-unpacked', 'resources', 'browser-extension'),
  ]
  const local = process.env.LOCALAPPDATA
  if (local) {
    list.push(path.join(local, 'Programs', 'SentryVault', 'resources', 'browser-extension'))
  }
  return list
}

function sync() {
  for (const name of ['chrome', 'firefox']) {
    const manifest = path.join(DIST, name, 'manifest.json')
    if (!fs.existsSync(manifest)) {
      throw new Error('нет ' + manifest + ' — сначала выполните npm run ext')
    }
  }

  const report = []
  for (const dest of destinations()) {
    if (!fs.existsSync(dest)) {
      report.push('пропуск (папки нет): ' + dest)
      continue
    }
    try {
      for (const name of ['chrome', 'firefox']) {
        fs.cpSync(path.join(DIST, name), path.join(dest, name), { recursive: true, force: true })
      }
      if (fs.existsSync(SIGNED)) {
        const signedDir = path.join(dest, 'firefox-signed')
        fs.mkdirSync(signedDir, { recursive: true })
        fs.copyFileSync(SIGNED, path.join(signedDir, 'sentry-vault.xpi'))
      }
      // В ресурсы попадает только подписанный sentry-vault.xpi.
      // Неподписанные архивы из dist сюда не кладём.
      for (const name of fs.readdirSync(dest)) {
        if (/^sentry-vault-.*\.xpi$/i.test(name) || name === 'README.txt') {
          fs.rmSync(path.join(dest, name), { force: true })
        }
      }
      report.push('обновлено: ' + dest)
    } catch (e) {
      report.push('ошибка ' + dest + ': ' + String((e && e.message) || e))
    }
  }
  return report
}

if (require.main === module) {
  try {
    for (const line of sync()) console.log('sync: ' + line)
  } catch (e) {
    console.error('sync: ' + String((e && e.message) || e))
    process.exit(1)
  }
}

module.exports = { sync }
