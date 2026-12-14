// Где лежат готовые сборки расширения.
// В dev — browser-extension/dist, в собранном приложении — resources/browser-extension.
function extensionDir() {
  const path = require('node:path')
  const fs = require('node:fs')
  const { app } = require('electron')
  const candidates = [
    path.join(process.resourcesPath || '', 'browser-extension'),
    path.join(app.getAppPath(), 'browser-extension', 'dist'),
    path.join(__dirname, '..', '..', 'browser-extension', 'dist'),
  ]
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c
    } catch {}
  }
  return null
}

module.exports = { extensionDir }
