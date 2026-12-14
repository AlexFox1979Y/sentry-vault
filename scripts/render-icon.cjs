// Рендерит scripts/icon.svg в build/icon.png (512x512) через оффскрин-окно Electron.
// Запуск: npx electron scripts/render-icon.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu')

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8')
  const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')

  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, nodeIntegration: false },
  })
  await win.loadURL(url)
  await new Promise((r) => setTimeout(r, 400))
  const img = await win.webContents.capturePage()

  const outDir = path.join(__dirname, '..', 'build')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'icon.png'), img.toPNG())
  console.log('ICON written →', path.join(outDir, 'icon.png'))
  app.quit()
})