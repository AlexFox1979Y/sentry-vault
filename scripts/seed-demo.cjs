// Заполняет демо-хранилище записями и настройкой demo-режима,
// чтобы приложение при запуске вело себя как "рабочее" (locked → vault).
// Мастер-пароль: TestMaster123!
const path = require('node:path')
const fs = require('node:fs')
const vault = require('../electron/lib/vault')
const itemsModel = require('../electron/lib/items')

const MASTER = 'TestMaster123!'
const userData = path.join(process.env.APPDATA || process.env.HOME || '.', 'Sentry Vault')
const dir = path.join(userData, 'demo-vault')

;(async () => {
  fs.mkdirSync(dir, { recursive: true })

  // meta (scrypt-рекорд)
  const rec = await vault.initialize(MASTER)
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ master: JSON.stringify(rec) }, null, 2))

  // записи
  const now = new Date().toISOString()
  const mk = (name, secret, pub) => {
    const id = `seed-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    const row = itemsModel.encryptRecord(
      id,
      { name, tags: pub.tags || [], favorite: pub.favorite || false, deleted: false, created_at: pub.created_at || now, updated_at: pub.updated_at || now },
      {
        username: pub.username || '',
        password: secret || '',
        url: pub.url || '',
        notes: pub.notes || '',
        totpSecret: pub.totpSecret || '',
        customFields: pub.customFields || [],
        passwordHistory: [],
      },
    )
    return row
  }

  const items = [
    mk('GitHub', 'kD9f!sQ2$mX8@vL5#pR3', {
      username: 'octocat@dev.io', url: 'https://github.com', tags: ['работа', 'dev'],
      notes: 'Личный репозиторий + 2FA в приложении.\nРезервный email: octocat@gmail.com',
      customFields: [{ id: 'c1', label: 'API Token', value: 'ghp_8F2k1XyZ9qP', type: 'password' }],
    }),
    mk('Яндекс Почта', 'aX#4eR7tU2wQ!9nM5kL', {
      username: 'ivan.petrov@ya.ru', url: 'https://mail.yandex.ru', tags: ['почта'],
      updated_at: new Date(Date.now() - 86400000 * 12).toISOString(),
    }),
    mk('Личный банк', '&B7vN2xC6zQ4$Lm8KwE', {
      username: '0001 3345 8821 0027', url: 'https://online.bank.ru', tags: ['финансы'],
      totpSecret: 'JBSWY3DPEHPK3PXP',
      customFields: [{ id: 'c2', label: 'Пин-код', value: '4820', type: 'password' }],
      favorite: true,
    }),
    mk('Google', 'zQ5!tR8wE3#yU7iO2pA1', {
      username: 'ivan.petrov@gmail.com', url: 'https://accounts.google.com', tags: ['почта'],
      favorite: true, updated_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    }),
    mk('Netflix', 'j6K3!lN8wP2@vB5xM4q', {
      username: 'ivan.petrov@gmail.com', url: 'https://netflix.com', tags: ['развлечения'],
      customFields: [{ id: 'c3', label: 'Пин профиля', value: '1612', type: 'text' }],
    }),
    mk('Steam', 'cV9$aM4kR7#eW2sN6tX', {
      username: 'iron_fist', url: 'https://store.steampowered.com', tags: ['игры'],
      notes: 'Карта привязана', updated_at: new Date(Date.now() - 86400000 * 40).toISOString(),
    }),
    mk('Wi-Fi Домашний', 'home.sw-8$Xzv', {
      username: 'router-admin', url: '192.168.0.1', tags: ['дом'],
    }),
  ]

  fs.writeFileSync(path.join(dir, 'items.json'), JSON.stringify(items, null, 2))

  // settings.json — режим demo (пароль БД пустой, blob не нужен)
  const settings = {
    db: { mode: 'demo', host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'sentry_vault', ssl: false },
    app: { theme: 'dark', timeoutMin: 5, bufferClearSec: 30, hidePasswordsByDefault: true, lockOnBlur: false, compactList: false },
  }
  fs.mkdirSync(userData, { recursive: true })
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(settings, null, 2))

  console.log('OK →', userData)
  console.log('Записей:', items.length, '· мастер-пароль: TestMaster123!')
})().catch((e) => { console.error(e); process.exit(1) })
