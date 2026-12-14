// Preload: безопасный мост renderer ⇄ main через contextBridge.
// Renderer не имеет доступа к Node — только к этому API.
const { contextBridge, ipcRenderer } = require('electron')

const SENSITIVE_CHANNELS = new Set(['vault:list', 'vault:get', 'vault:create', 'vault:update'])

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args)
}

function on(channel, fn) {
  const wrapped = (_e, data) => fn(data)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const api = {
  getState: () => invoke('app:getState'),

  db: {
    test: (config) => invoke('db:test', config),
    connect: (config) => invoke('db:connect', config),
    useDemo: () => invoke('db:useDemo'),
    disconnect: () => invoke('db:disconnect'),
  },

  sync: {
    now: () => invoke('sync:now'),
    status: () => invoke('sync:status'),
  },

  // Профили (локальные хранилища) и режим «Чужой ПК»
  profile: {
    info: () => invoke('profile:info'),
    create: (opts) => invoke('profile:create', opts),
    switch: (id) => invoke('profile:switch', id),
    rename: (name, id) => invoke('profile:rename', name, id),
    setGuest: (guest) => invoke('profile:setGuest', guest),
    remove: (id) => invoke('profile:remove', id),
    wipeLocal: (opts) => invoke('profile:wipeLocal', opts),
    quitWithWipe: () => invoke('app:quit-with-wipe'),
  },

  bridge: {
    info: () => invoke('bridge:info'),
    regenerateToken: () => invoke('bridge:regenerateToken'),
    openExtensionFolder: () => invoke('bridge:openExtensionFolder'),
    browsers: () => invoke('bridge:browsers'),
    installExtension: (id) => invoke('bridge:installExtension', id),
    openBrowserFolder: (id) => invoke('bridge:openBrowserFolder', id),
  },

  vault: {
    initialize: (master) => invoke('vault:initialize', master),
    unlock: (master) => invoke('vault:unlock', master),
    lock: () => invoke('vault:lock'),
    changeMaster: (current, next) => invoke('vault:changeMaster', current, next),
    list: (includeDeleted) => invoke('vault:list', includeDeleted),
    get: (id) => invoke('vault:get', id),
    create: (payload) => invoke('vault:create', payload),
    update: (id, payload) => invoke('vault:update', id, payload),
    toggleFavorite: (id) => invoke('vault:toggleFavorite', id),
    trash: (id) => invoke('vault:trash', id),
    restore: (id) => invoke('vault:restore', id),
    purge: (id) => invoke('vault:purge', id),
    fillTags: (tag) => invoke('vault:fillTags', tag),
  },

  // Импорт паролей: браузеры и CSV. Пароли остаются в main-процессе.
  import: {
    scan: () => invoke('import:scan'),
    preview: (sourceId, opts) => invoke('import:preview', sourceId, opts),
    previewCsv: () => invoke('import:previewCsv'),
    commit: (sessionId, opts) => invoke('import:commit', sessionId, opts),
    cancel: (sessionId) => invoke('import:cancel', sessionId),
  },

  clipboard: {
    copy: (text, clearSeconds) => invoke('clipboard:copy', { text, clearSeconds }),
    clear: () => invoke('clipboard:clear'),
  },

  app: {
    getSettings: () => invoke('settings:get'),
    saveApp: (patch) => invoke('settings:saveApp', patch),
  },

  win: {
    minimize: () => invoke('window:minimize'),
    maximize: () => invoke('window:maximize'),
    close: () => invoke('window:close'),
    hideToTray: () => invoke('window:hideToTray'),
  },

  // «О программе» и автообновление
  about: {
    info: () => invoke('update:info'),
    show: () => invoke('app:about'),
    quit: () => invoke('app:quit'),
  },

  update: {
    state: () => invoke('update:state'),
    check: () => invoke('update:check'),
    install: () => invoke('update:install'),
  },

  shell: {
    open: (url) => invoke('shell:openExternal', url),
    openAndFill: (url, browserId) => invoke('shell:openAndFill', url, browserId),
  },

  screenshot: (name) => invoke('dev:screenshot', name),

  activity: {
    ping: () => invoke('activity:ping'),
  },

  // Ответ на тематический диалог, показанный в окне по запросу main
  dialog: {
    respond: (id, ok) => ipcRenderer.send('dialog:respond', id, !!ok),
  },

  events: {
    // main просит показать подтверждение/сообщение в стиле приложения
    onDialogRequest: (fn) => on('dialog:request', fn),
    onLock: (fn) => on('session:locked', fn),
    onUnlock: (fn) => on('session:unlocked', fn),
    onDbChanged: (fn) => on('db:changed', fn),
    onSync: (fn) => on('sync:status', fn),
    onMaximized: (fn) => on('window:maximized', fn),
    onAbout: (fn) => on('app:about', fn),
    onNavigate: (fn) => on('app:navigate', fn),
    onUpdate: (fn) => on('update:status', fn),
    // сменился профиль (или его локальные данные) — renderer перечитывает состояние
    onProfileChanged: (fn) => on('app:profileChanged', fn),
  },

  // dev-флаги (SV_AUTOSHOT) — только для автоматической проверки UI
  demoFlags: {
    autoSelect: typeof process !== 'undefined' && !!process.env.SV_AUTOSHOT && !!process.env.SV_MASTER,
  },
}

contextBridge.exposeInMainWorld('sv', api)
