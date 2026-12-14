// Preload для всплывающего меню трея (tray-menu.html).
// Страница изолирована: наружу отдаём только приём модели меню, отправку
// выбранного действия и сообщение о фактической высоте карточки.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('trayApi', {
  onModel: (fn) => {
    ipcRenderer.on('tray:model', (_e, model) => fn(model))
  },
  size: (height) => ipcRenderer.send('tray:size', height),
  act: (action) => ipcRenderer.send('tray:act', String(action || '')),
})
