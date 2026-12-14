// Модель записи: публичная часть (name, tags...) хранится открыто для поиска,
// чувствительная часть (username/password/url/notes/totp/customFields/history)
// шифруется AES-256-GCM и кладётся в поле `data` как один envelope.
const vault = require('./vault')

// Чувствительная часть записи (то, что шифруем)
function emptySecret() {
  return { username: '', password: '', email: '', apiKey: '', url: '', notes: '', totpSecret: '', customFields: [], passwordHistory: [] }
}

function AAD(id) {
  return `sv-item\x00${id}`
}

// public: { name, tags, favorite, deleted }
// secret: объект чувствительных полей
function encryptRecord(id, public, secret) {
  const payload = { ...emptySecret(), ...(secret || {}) }
  return {
    id,
    name: public.name == null ? '' : String(public.name),
    tags: Array.isArray(public.tags) ? public.tags.filter(Boolean) : [],
    favorite: public.favorite ? 1 : 0,
    deleted: public.deleted ? 1 : 0,
    data: JSON.stringify(vault.encrypt(JSON.stringify(payload), AAD(id))),
    created_at: public.created_at || new Date().toISOString(),
    updated_at: public.updated_at || new Date().toISOString(),
  }
}

// row: объект из БД (может не содержать полной data — тогда secret пустой)
function decryptRow(row) {
  if (!row) return null
  let secret = emptySecret()
  if (row.data) {
    try {
      const envelope = JSON.parse(row.data)
      secret = { ...secret, ...JSON.parse(vault.decrypt(envelope, AAD(row.id))) }
    } catch {
      // повреждённая запись — оставляем пустую чувствительную часть
    }
  }
  return {
    id: row.id,
    name: row.name == null ? '' : String(row.name),
    tags: Array.isArray(row.tags) ? row.tags : [],
    favorite: !!row.favorite,
    deleted: !!row.deleted,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...secret,
  }
}

// компактная версия для списка (без пароля и истории в payload)
function forList(row) {
  const r = decryptRow(row)
  return {
    id: r.id,
    name: r.name,
    username: r.username,
    url: r.url,
    tags: r.tags,
    favorite: r.favorite,
    updated_at: r.updated_at,
  }
}

function forDetail(row) {
  return decryptRow(row)
}

module.exports = { encryptRecord, decryptRow, forList, forDetail, emptySecret }
