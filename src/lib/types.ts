export interface AppSettings {
  theme: 'dark' | 'light' | 'system'
  accent: string
  timeoutMin: number
  bufferClearSec: number
  hidePasswordsByDefault: boolean
  lockOnBlur: boolean
  compactList: boolean
  // закрывать окно в трей вместо выхода (мост автозаполнения продолжает работать)
  closeToTray?: boolean
  // браузер для кнопки «Открыть сайт»: 'default' | 'chrome' | 'edge' | 'yandex' | 'firefox'
  openBrowser?: string
}

// Информация о приложении для диалога «О программе»
export interface AppInfo {
  version: string
  packaged: boolean
  electron: string
  chrome: string
  node: string
  platform: string
  arch: string
}

// Состояние автообновления
export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'ready' | 'error' | 'unsupported'
  currentVersion: string
  version: string | null
  percent: number
  error: string | null
  releaseNotes: string | null
  packaged?: boolean
}

export type StorageMode = 'sqlite' | 'mysql' | 'sync' | 'demo'

export interface DbConfig {
  mode: StorageMode
  host: string
  port: number
  user: string
  password: string
  database: string
  ssl: boolean
}

export interface BridgeInfo {
  running: boolean
  port: number
  token: string
  enabled: boolean
  locked: boolean
  extensionSeen: boolean
}

// Браузер, в который можно установить расширение
export interface BrowserEntry {
  id: string
  name: string
  installed: boolean
  // Поддержка встроена в сам браузер (Pipe Browser) — расширение не требуется
  builtin?: boolean
}

export interface InstallResult {
  ok: boolean
  id?: string
  browser?: string
  path?: string
  extUrl?: string
  copied?: string
  launched?: boolean
  navigated?: boolean
  navCode?: string
  permanent?: boolean
  adminPrompt?: boolean
  running?: boolean
  opened?: boolean
  error?: string
}

export interface SyncStatus {
  mode: string
  mysqlUp: boolean
  syncing: boolean
  running: boolean
  lastSyncAt: string | null
  lastError: string | null
  pendingChanges: boolean
  remoteConfigured: boolean
  conflict: boolean
}

export interface CustomField {
  id: string
  label: string
  value: string
  type: 'text' | 'password' | 'otp'
}

export interface PasswordHistoryEntry {
  password: string
  at: string
}

export interface VaultItem {
  id: string
  name: string
  username: string
  password: string
  email: string
  apiKey: string
  url: string
  notes: string
  totpSecret: string
  customFields: CustomField[]
  passwordHistory: PasswordHistoryEntry[]
  tags: string[]
  favorite: boolean
  deleted: boolean
  createdAt: string
  updatedAt: string
}

export interface ListItem {
  id: string
  name: string
  username: string
  url: string
  tags: string[]
  favorite: boolean
  updatedAt: string
}

export interface AppState {
  ready: boolean
  metaPresent: boolean
  locked: boolean
  firstRun: boolean
  dbMode: StorageMode | null
  error: string | null
  settings: AppSettings
  hasDbConfig: boolean
  sync: SyncStatus
  db: {
    mode: StorageMode
    host: string
    port: number
    user: string
    database: string
    ssl: boolean
    hasPassword?: boolean
  }
  // активный профиль (локальное хранилище) и список профилей
  profile?: ProfileInfo
}

// Профиль — отдельный набор локальных данных: своя база, свой SQLite, свой
// мастер-пароль (он хранится в самой базе, а не в профиле).
export interface ProfileEntry {
  id: string
  name: string
  guest: boolean
  createdAt: string
  lastUsedAt: string | null
  active: boolean
}

export interface ProfileInfo {
  id: string | null
  name: string | null
  guest: boolean
  dir: string | null
  profiles: ProfileEntry[]
}

export interface DbResult {
  ok: boolean
  error?: string
  message?: string
  mode?: string
  firstRun?: boolean
}

export interface UnlockResult {
  ok: boolean
  message?: string
  left?: number
  lockedOut?: boolean
  wait?: number
  firstRun?: boolean
}

// --- Импорт паролей из браузеров и CSV ---

export interface ImportSource {
  id: string
  // 'firefox' | 'chromium' | 'csv'
  kind: string
  // 'firefox' | 'chrome' | 'edge' | 'yandex' | 'brave' | 'vivaldi' | 'opera' | 'csv'
  browser: string
  title: string
  // имя профиля браузера или имя CSV-файла
  profile: string
  count: number
  // записи старой схемы (v10) и app-bound (v20) — для подсказки в интерфейсе
  legacy: number
  appBound: number
  supported: boolean
  error: string | null
  // тег, которым будут помечены импортированные записи
  tag: string
}

export interface ImportPreviewItem {
  name: string
  username: string
  host: string
  url: string
  duplicate: boolean
}

export interface ImportPreview {
  ok: boolean
  sessionId?: string
  items?: ImportPreviewItem[]
  total?: number
  duplicates?: number
  source?: ImportSource
  skipped?: number
  skippedAppBound?: number
  failed?: number
  // тег, который получат импортированные записи
  tag?: string
  // профиль Firefox защищён мастер-паролем — нужен ввод
  needPassword?: boolean
  // Chromium 127+: пароли под app-bound, нужен экспорт в CSV
  appBound?: boolean
  canceled?: boolean
  error?: string
}

export interface ImportResult {
  ok: boolean
  created?: number
  skipped?: number
  failed?: number
  total?: number
  tag?: string
  error?: string
}

// Запрос на тематический диалог из main-процесса (dialog:request)
export interface DialogRequest {
  id: number
  kind: 'alert' | 'confirm'
  tone?: 'info' | 'warning' | 'danger' | 'success'
  title?: string
  message?: string
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}
