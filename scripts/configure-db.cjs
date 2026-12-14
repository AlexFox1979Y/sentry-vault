// Сохраняет настройку подключения к MySQL в приложение (пароль шифруется safeStorage).
//
// Параметры берутся из переменных окружения, в коде нет ни хоста, ни пароля:
//   $env:SV_DB_HOST = "db.example.com"
//   $env:SV_DB_PORT = "3306"
//   $env:SV_DB_USER = "alex"
//   $env:SV_DB_PASS = "..."          # необязательно, если пароля нет
//   $env:SV_DB_NAME = "sentry_vault"
//   $env:SV_DB_MODE = "sync"         # sqlite | mysql | sync
//   npx electron scripts/configure-db.cjs
const { app, safeStorage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')
// Чтобы писать в тот же userData, что и само приложение (productName)
app.setName('Sentry Vault')

app.whenReady().then(async () => {
  const file = path.join(app.getPath('userData'), 'settings.json')
  // сохраняем пользовательские настройки внешнего вида, если они уже есть
  let existingApp = {}
  try {
    if (fs.existsSync(file)) {
      const cur = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (cur.app) existingApp = cur.app
    }
  } catch {
    // файла нет или он повреждён — начинаем с пустых настроек вида
  }

  const env = process.env
  const dbPassword = env.SV_DB_PASS || ''
  const settings = {
    db: {
      mode: env.SV_DB_MODE || 'sqlite',
      host: env.SV_DB_HOST || '127.0.0.1',
      port: Number(env.SV_DB_PORT || 3306),
      user: env.SV_DB_USER || 'root',
      password: '',
      database: env.SV_DB_NAME || 'sentry_vault',
      ssl: env.SV_DB_SSL === '1',
    },
    app: {
      theme: existingApp.theme || 'dark',
      timeoutMin: existingApp.timeoutMin ?? 5,
      bufferClearSec: existingApp.bufferClearSec ?? 30,
      hidePasswordsByDefault: existingApp.hidePasswordsByDefault ?? true,
      lockOnBlur: existingApp.lockOnBlur ?? false,
      compactList: existingApp.compactList ?? false,
    },
  }

  // шифруем пароль БД через DPAPI (Windows), в файл пишем пустой пароль + blob
  if (dbPassword) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        settings.blob = safeStorage.encryptString(dbPassword).toString('base64')
        console.log('Пароль БД зашифрован через safeStorage (DPAPI)')
      } else {
        settings.db.password = dbPassword
        console.log('ВНИМАНИЕ: safeStorage недоступен, пароль записан открытым текстом')
      }
    } catch (e) {
      settings.db.password = dbPassword
      console.log('ВНИМАНИЕ: ошибка шифрования, пароль записан открытым текстом:', e.message)
    }
  }

  fs.writeFileSync(file, JSON.stringify(settings, null, 2), 'utf8')
  console.log('Настройки записаны →', file)
  // сам пароль не печатаем
  console.log(JSON.stringify({ ...settings, blob: settings.blob ? '<зашифрован>' : undefined }, null, 2))
  app.quit()
})
