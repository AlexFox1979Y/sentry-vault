// Сборка .xpi для Firefox: упаковывает готовую папку dist/firefox так, чтобы
// manifest.json лежал в корне архива (именно в таком виде файл принимает AMO
// и устанавливает Firefox).
//
// Запуск: npm run xpi
// Результат: browser-extension/dist/sentry-vault-<версия>.xpi
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, 'dist', 'firefox')
const OUT_DIR = path.join(__dirname, 'dist')

function fail(message) {
  console.error('xpi: ' + message)
  process.exit(1)
}

let archiver
try {
  // archiver приходит вместе с electron-builder, отдельная зависимость не нужна
  archiver = require('archiver')
} catch {
  fail('не найден модуль archiver. Выполните npm install.')
}

if (!fs.existsSync(path.join(ROOT, 'manifest.json'))) {
  fail('нет dist/firefox/manifest.json — сначала выполните npm run ext')
}

const manifestPath = path.join(ROOT, 'manifest.json')
let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
} catch (e) {
  fail('manifest.json не читается: ' + String((e && e.message) || e))
}

// AMO требует id в формате GUID или строки, похожей на email
const gecko = (manifest.browser_specific_settings || {}).gecko || {}
if (!gecko.id) fail('в манифесте нет browser_specific_settings.gecko.id')
if (!/^\{[0-9a-f-]{36}\}$/i.test(gecko.id) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(gecko.id)) {
  fail(`id "${gecko.id}" не похож ни на GUID, ни на email — AMO такой не примет`)
}
if (manifest.manifest_version !== 3) fail('ожидается manifest_version 3')

// Собираем список файлов и заодно проверяем, что всё из манифеста на месте
function walk(dir, base) {
  const out = []
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const rel = base ? base + '/' + name : name
    const st = fs.statSync(full)
    if (st.isDirectory()) out.push(...walk(full, rel))
    else out.push(rel)
  }
  return out
}

const files = walk(ROOT, '')
const required = ['manifest.json']
const bg = manifest.background || {}
for (const s of [].concat(bg.scripts || [], bg.service_worker || [])) required.push(s)
for (const cs of manifest.content_scripts || []) {
  for (const f of [].concat(cs.js || [], cs.css || [])) required.push(f)
}
if (manifest.action && manifest.action.default_popup) required.push(manifest.action.default_popup)
if (manifest.options_ui && manifest.options_ui.page) required.push(manifest.options_ui.page)
for (const size of Object.keys(manifest.icons || {})) required.push(manifest.icons[size])

const missing = required.filter((f) => !files.includes(f))
if (missing.length) fail('в сборке нет файлов: ' + missing.join(', '))

const version = String(manifest.version || '0.0.0')
const out = path.join(OUT_DIR, `sentry-vault-${version}.xpi`)

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  try {
    fs.rmSync(out, { force: true })
  } catch {}

  const stream = fs.createWriteStream(out)
  const zip = archiver('zip', { zlib: { level: 9 } })

  const done = new Promise((resolve, reject) => {
    stream.on('close', resolve)
    stream.on('error', reject)
    zip.on('error', reject)
  })

  zip.pipe(stream)
  // manifest.json кладём первым — так архив однозначно корректен для AMO
  zip.file(manifestPath, { name: 'manifest.json' })
  for (const rel of files) {
    if (rel === 'manifest.json') continue
    zip.file(path.join(ROOT, rel), { name: rel })
  }
  await zip.finalize()
  await done

  const size = fs.statSync(out).size
  console.log('xpi: готово')
  console.log('  файл:    ' + out)
  console.log('  id:      ' + gecko.id)
  console.log('  версия:  ' + version)
  console.log('  файлов:  ' + files.length)
  console.log('  размер:  ' + (size / 1024).toFixed(1) + ' КБ')
  console.log('')
  console.log('Дальше: загрузите файл на https://addons.mozilla.org/developers/addon/submit/distribution')
  console.log('        (вариант «On your own» / self-distribution), затем скачайте подписанный .xpi.')
  console.log('        Дополнение помечено admin_install_only, поэтому ставится не двойным кликом,')
  console.log('        а политикой Firefox: положите подписанный файл в resources/browser-extension/')
  console.log('        firefox-signed/sentry-vault.xpi и нажмите «Установить» в настройках приложения.')
}

main().catch((e) => fail(String((e && e.message) || e)))
