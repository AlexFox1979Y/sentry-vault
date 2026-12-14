// Разбор CSV-экспорта паролей.
//
// CSV отдаёт почти каждый менеджер и каждый браузер: Chrome/Edge/Яндекс,
// Bitwarden, 1Password, KeePass, LastPass. Заголовки у всех разные, поэтому
// колонки ищутся по набору синонимов, а не по позиции. Это же нужно для
// Chromium 127+: app-bound шифрование не даёт прочитать Login Data, и штатный
// экспорт в CSV — единственный поддерживаемый браузером путь.
const fs = require('node:fs')

const ALIASES = {
  name: ['name', 'title', 'account', 'entry', 'имя', 'название', 'запись'],
  url: ['url', 'uri', 'website', 'web site', 'web_site', 'login uri', 'login_uri', 'login url', 'login_url', 'веб-сайт', 'адрес', 'сайт', 'ссылка'],
  username: ['username', 'user', 'user name', 'user_name', 'login', 'login name', 'login_name', 'login username', 'login_username', 'логин', 'имя пользователя', 'пользователь'],
  password: ['password', 'pass', 'login password', 'login_password', 'пароль'],
  notes: ['note', 'notes', 'comments', 'comment', 'extra', 'заметки', 'заметка', 'комментарий'],
  tags: ['tags', 'tag', 'grouping', 'group', 'folder', 'категория', 'группа', 'папка', 'теги'],
  totp: ['totp', 'otpauth', 'login_totp', 'two factor', '2fa'],
}

// Нормализация заголовка: нижний регистр, без лишних пробелов и кавычек
function norm(s) {
  return String(s || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

// Выбор разделителя по первой непустой строке (вне кавычек)
function sniffDelimiter(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '') || ''
  let inQuotes = false
  const counts = { ',': 0, ';': 0, '\t': 0 }
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && ch in counts) counts[ch]++
  }
  let best = ','
  for (const d of [',', ';', '\t']) if (counts[d] > counts[best]) best = d
  return best
}

// Полноценный разбор CSV: кавычки, удвоенные кавычки, переводы строк в полях
function parseText(text) {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const delimiter = sniffDelimiter(src)
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch !== '\r') {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''))
}

// Найти индексы колонок по заголовку
function mapHeader(header) {
  const cols = {}
  header.forEach((raw, idx) => {
    const h = norm(raw)
    for (const [key, names] of Object.entries(ALIASES)) {
      if (cols[key] != null) continue
      if (names.includes(h)) cols[key] = idx
    }
  })
  return cols
}

function hostOf(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s)
    if (!/^https?:$/.test(u.protocol)) return ''
    return u.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return s
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split(':')[0]
  }
}

// rows — результат parseText. Возвращает { ok, items, skipped, error }
function toEntries(rows) {
  if (!rows.length) return { ok: false, error: 'Файл пуст' }

  // Заголовок — среди первых пяти строк, где есть столбец пароля
  let headerIdx = -1
  let cols = {}
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const c = mapHeader(rows[i])
    if (c.password != null) {
      headerIdx = i
      cols = c
      break
    }
  }
  if (headerIdx < 0) return { ok: false, error: 'Не найден столбец с паролями — это не CSV экспорт паролей' }

  const items = []
  let skipped = 0
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i]
    const at = (k) => (cols[k] == null ? '' : String(r[cols[k]] == null ? '' : r[cols[k]]).trim())
    const password = at('password')
    const username = at('username')
    if (!password && !username) {
      skipped++
      continue
    }
    const rawUrl = at('url')
    const host = hostOf(rawUrl)
    const name = at('name') || host || 'Без названия'
    const url = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : host ? 'https://' + host : ''
    const tags = at('tags')
      .split(/[,;]/)
      .map((t) => t.trim())
      .filter(Boolean)
    items.push({
      name,
      username,
      password,
      host,
      url,
      notes: at('notes'),
      tags,
      totp: at('totp'),
    })
  }
  if (!items.length) return { ok: false, error: 'В файле не нашлось ни одной записи с паролем' }
  return { ok: true, items, skipped }
}

function parseFile(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    return { ok: false, error: 'Не удалось прочитать файл: ' + (e && e.message ? e.message : e) }
  }
  return toEntries(parseText(text))
}

module.exports = { parseText, toEntries, parseFile, hostOf }