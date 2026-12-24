import type {
  AppInfo,
  AppSettings,
  BridgeInfo,
  BrowserEntry,
  DbConfig,
  DbResult,
  DialogRequest,
  ImportPreview,
  ImportResult,
  ImportSource,
  InstallResult,
  ListItem,
  ProfileEntry,
  ProfileInfo,
  SyncStatus,
  UnlockResult,
  UpdateState,
  VaultItem,
} from './types'

declare global {
  interface Window {
    sv: SvApi
  }
}

export interface SvApi {
  getState: () => Promise<import('./types').AppState>
  db: {
    test: (config: DbConfig) => Promise<DbResult>
    connect: (config: DbConfig) => Promise<DbResult>
    useDemo: () => Promise<DbResult>
    disconnect: () => Promise<{ ok: boolean }>
  }
  sync: {
    now: () => Promise<{ ok: boolean; offline?: boolean; busy?: boolean }>
    status: () => Promise<SyncStatus>
  }
  // Профили (локальные хранилища) и режим «Чужой ПК»
  profile: {
    info: () => Promise<ProfileInfo>
    create: (opts?: { name?: string; guest?: boolean }) => Promise<{ ok: boolean; profile?: ProfileEntry; error?: string }>
    switch: (id: string) => Promise<{ ok: boolean; error?: string; same?: boolean }>
    rename: (name: string, id?: string) => Promise<{ ok: boolean; error?: string; profile?: ProfileEntry }>
    setGuest: (guest: boolean) => Promise<{ ok: boolean; error?: string; profile?: ProfileEntry }>
    remove: (id?: string) => Promise<{ ok: boolean; error?: string; profiles?: ProfileEntry[] }>
    wipeLocal: (opts?: { keep?: string[] }) => Promise<{ ok: boolean; removed?: string[]; error?: string }>
    quitWithWipe: () => Promise<{ ok: boolean; cancelled?: boolean }>
  }
  bridge: {
    info: () => Promise<BridgeInfo>
    regenerateToken: () => Promise<{ ok: boolean; token: string }>
    openExtensionFolder: () => Promise<{ ok: boolean; path?: string; error?: string }>
    browsers: () => Promise<BrowserEntry[]>
    installExtension: (id: string) => Promise<InstallResult>
    openBrowserFolder: (id: string) => Promise<{ ok: boolean; path?: string; error?: string }>
  }
  vault: {
    initialize: (master: string) => Promise<{ ok: boolean; message?: string }>
    unlock: (master: string) => Promise<UnlockResult>
    lock: () => Promise<{ ok: boolean }>
    changeMaster: (current: string, next: string) => Promise<{ ok: boolean; message?: string }>
    list: (includeDeleted?: boolean) => Promise<ListItem[]>
    get: (id: string) => Promise<VaultItem>
    create: (payload: Partial<VaultItem>) => Promise<{ id: string; item: VaultItem }>
    update: (id: string, payload: Partial<VaultItem>) => Promise<{ id: string; item: VaultItem }>
    toggleFavorite: (id: string) => Promise<{ ok: boolean; favorite: boolean }>
    trash: (id: string) => Promise<{ ok: boolean }>
    restore: (id: string) => Promise<{ ok: boolean }>
    purge: (id: string) => Promise<{ ok: boolean }>
    // проставить тег записям без тегов
    fillTags: (tag?: string) => Promise<{ ok: boolean; updated: number; total: number; tag: string }>
  }
  clipboard: {
    copy: (text: string, clearSeconds?: number) => Promise<{ clearSeconds: number }>
    clear: () => Promise<{ ok: boolean }>
  }
  import: {
    scan: () => Promise<{ ok: boolean; sources: ImportSource[] }>
    preview: (sourceId: string, opts?: { password?: string }) => Promise<ImportPreview>
    previewCsv: () => Promise<ImportPreview>
    commit: (
      sessionId: string,
      opts?: { skipDuplicates?: boolean },
    ) => Promise<ImportResult>
    cancel: (sessionId: string) => Promise<{ ok: boolean }>
  }
  app: {
    getSettings: () => Promise<Partial<AppSettings>>
    saveApp: (patch: Partial<AppSettings>) => Promise<Partial<AppSettings>>
  }
  win: {
    minimize: () => Promise<void>
    maximize: () => Promise<void>
    close: () => Promise<void>
    hideToTray: () => Promise<{ ok: boolean }>
  }
  // «О программе» и автообновление
  about: {
    info: () => Promise<AppInfo>
    show: () => Promise<{ ok: boolean }>
    quit: () => Promise<{ ok: boolean }>
  }
  update: {
    state: () => Promise<UpdateState>
    check: () => Promise<UpdateState>
    install: () => Promise<{ ok: boolean; error?: string }>
  }
  shell: {
    open: (url: string) => Promise<{ ok: boolean }>
    openAndFill: (url: string, browserId?: string) => Promise<{
      ok: boolean
      id?: string
      browser?: string
      host?: string
      extensionSeen?: boolean
      // Браузер со встроенной поддержкой (Pipe Browser): автозаполнение работает без расширения
      builtin?: boolean
      error?: string
    }>
  }
  activity: {
    ping: () => Promise<boolean>
  }
  // Тематические диалоги, запрошенные из main-процесса
  dialog: {
    respond: (id: number, ok: boolean) => void
  }
  events: {
    onDialogRequest: (fn: (req: DialogRequest) => void) => () => void
    onLock: (fn: () => void) => () => void
    onUnlock: (fn: () => void) => () => void
    onDbChanged: (fn: (d: { mode: string; firstRun: boolean }) => void) => () => void
    onSync: (fn: (s: SyncStatus) => void) => () => void
    onMaximized: (fn: (max: boolean) => void) => () => void
    // «О программе» из меню трея
    onAbout: (fn: () => void) => () => void
    // навигация из трея: 'settings' | 'vault' | 'trash'
    onNavigate: (fn: (screen: string) => void) => () => void
    // прогресс автообновления
    onUpdate: (fn: (s: UpdateState) => void) => () => void
    // сменился профиль или его локальные данные
    onProfileChanged: (fn: () => void) => () => void
  }
}
