// Скачивание подписанного .xpi из AMO по API (JWT-авторизация).
//
// Нужен, чтобы не ходить в кабинет AMO руками: после `npm run xpi` и загрузки
// файла в AMO подпись забирается одной командой.
//
// Ключи берутся из переменных окружения (в файлы проекта не попадают):
//   $env:AMO_ISSUER = "user:12345:67"
//   $env:AMO_SECRET = "<секрет>"
//   npm run sign -- 0.1.2
//
// Результат: browser-extension/firefox-signed/sentry-vault.xpi
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ISSUER = process.env.AMO_ISSUER || ''
const SECRET = process.env.AMO_SECRET || ''
const VERSION = process.argv[2] || ''

if (!ISSUER || !SECRET) {
  console.error('Задайте переменные AMO_ISSUER и AMO_SECRET (ключи: addons.mozilla.org/developers/addon/api/key/)')
  process.exit(2)
}
if (!VERSION) {
  console.error('Укажите версию: npm run sign -- 0.1.2')
  process.exit(2)
}

const SLUG = 'sentry-vault-автозаполнение'
const OUT = path.join(__dirname, 'firefox-signed', 'sentry-vault.xpi')
const BASE = 'https://addons.mozilla.org/api/v5'

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// AMO принимает JWT с алгоритмом HS256 и сроком жизни до 5 минут
function jwt() {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iss: ISSUER, jti: crypto.randomUUID(), iat: now, exp: now + 120 }))
  const sig = b64url(crypto.createHmac('sha256', SECRET).update(head + '.' + body).digest())
  return head + '.' + body + '.' + sig
}

async function main() {
  const url = `${BASE}/addons/addon/${encodeURIComponent(SLUG)}/versions/${encodeURIComponent(VERSION)}/`
  const res = await fetch(url, {
    headers: { Authorization: 'JWT ' + jwt(), Accept: 'application/json' },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`версия ${VERSION}: HTTP ${res.status} ${text.slice(0, 300)}`)

  const ver = JSON.parse(text)
  const file = ver.file || {}
  if (!file.url) throw new Error('в ответе AMO нет ссылки на файл')
  console.log(`версия:  ${ver.version} (${file.status})`)
  console.log(`файл:    ${file.url}`)

  const dl = await fetch(file.url.startsWith('http') ? file.url : 'https://addons.mozilla.org' + file.url, {
    headers: { Authorization: 'JWT ' + jwt() },
    redirect: 'follow',
  })
  if (!dl.ok) throw new Error(`скачивание: HTTP ${dl.status}`)
  const buf = Buffer.from(await dl.arrayBuffer())

  const sha = crypto.createHash('sha256').update(buf).digest('hex')
  const want = (file.hash && file.hash.sha256) || ''
  if (want && want !== sha) throw new Error('sha256 не совпал с AMO — файл повреждён')

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, buf)

  console.log(`сохранено: ${OUT}`)
  console.log(`байт:      ${buf.length}`)
  console.log(`sha256:    ${sha}`)
  console.log('')
  try {
    for (const line of require('./sync-installed.cjs').sync()) console.log('sync: ' + line)
  } catch (e) {
    console.error('sync: ' + String((e && e.message) || e))
  }
  console.log('')
  console.log('Дальше: приложение → «Автозаполнение в браузере» → «Установить» для Firefox')
}

main().catch((e) => {
  console.error('ОШИБКА: ' + ((e && e.message) || e))
  process.exit(1)
})
