// Делает build/icon.png и electron/assets/icon.png (512×512) из Sentry2.png —
// исходного значка в корне проекта. Запуск: npx electron scripts/render-icon.cjs
const { app, nativeImage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

app.whenReady().then(() => {
  const root = path.join(__dirname, '..')
  const src = path.join(root, 'Sentry2.png')
  const img = nativeImage.createFromPath(src).resize({ width: 512, height: 512, quality: 'best' })
  const png = img.toPNG()
  for (const rel of ['build/icon.png', 'electron/assets/icon.png']) {
    const out = path.join(root, rel)
    fs.writeFileSync(out, png)
    console.log('ICON written →', out)
  }
  app.quit()
})
