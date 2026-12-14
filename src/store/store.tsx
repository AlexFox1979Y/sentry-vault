import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppSettings,
  DbConfig,
  DbResult,
  ListItem,
  ProfileInfo,
  StorageMode,
  SyncStatus,
  VaultItem,
} from '@/lib/types'
import { sv } from '@/lib/sv'

export type Phase = 'boot' | 'dbSetup' | 'firstRun' | 'locked' | 'unlocked'
export type Screen = 'vault' | 'trash' | 'settings'
export type SortKey = 'name' | 'updated' | 'created'
export type DbMode = 'demo' | 'mysql' | 'sqlite' | 'sync' | null

export interface Toast {
  id: number
  kind: 'success' | 'error' | 'info' | 'copy'
  title: string
  desc?: string
  expiresAt?: number // для копирования — когда очистится буфер
  clearSec?: number
}

export interface CopyInfo {
  key: number
  label: string
  startedAt: number
  clearSec: number
}

interface FormState {
  mode: 'create' | 'edit'
  item?: VaultItem
}

interface StoreState {
  phase: Phase
  dbReady: boolean
  dbMode: DbMode
  metaPresent: boolean
  bootError: string | null
  settings: AppSettings
  dbConfig: { mode: StorageMode; host: string; port: number; user: string; database: string; ssl: boolean; hasPassword?: boolean }
  // активное локальное хранилище (профиль) и список всех хранилищ
  profile: ProfileInfo | null
  sync: SyncStatus
  items: ListItem[]
  detail: VaultItem | null
  selectedId: string | null
  screen: Screen
  search: string
  tagFilter: string | null
  onlyFavorites: boolean
  sortBy: SortKey
  form: FormState | null
  generatorOpen: boolean
  generatorForField: boolean
  toasts: Toast[]
  copyInfo: CopyInfo | null
  lockCountdown: number | null
  pendingSeed: ListItem[] | null
}

const initialState: StoreState = {
  phase: 'boot',
  dbReady: false,
  dbMode: null,
  metaPresent: false,
  bootError: null,
  settings: {
    theme: 'dark',
    accent: 'indigo',
    timeoutMin: 5,
    bufferClearSec: 30,
    hidePasswordsByDefault: true,
    lockOnBlur: false,
    compactList: false,
  },
  sync: {
    mode: 'sqlite',
    mysqlUp: false,
    syncing: false,
    running: false,
    lastSyncAt: null,
    lastError: null,
    pendingChanges: false,
    remoteConfigured: false,
    conflict: false,
  },
  dbConfig: { mode: 'sqlite', host: '', port: 3306, user: '', database: '', ssl: false },
  profile: null,
  items: [],
  detail: null,
  selectedId: null,
  screen: 'vault',
  search: '',
  tagFilter: null,
  onlyFavorites: false,
  sortBy: 'updated',
  form: null,
  generatorOpen: false,
  generatorForField: false,
  toasts: [],
  copyInfo: null,
  lockCountdown: null,
  pendingSeed: null,
}

const StoreContext = React.createContext<{
  state: StoreState
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set: (patch: Partial<StoreState>) => void
} | null>(null)

let toastSeq = 1

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setStateRaw] = useState<StoreState>(initialState)
  const set = useCallback((patch: Partial<StoreState>) => setStateRaw((s) => ({ ...s, ...patch })), [])
  const lastActive = useRef(Date.now())
  const [, forceTick] = useState(0)

  // --- тема ---
  useEffect(() => {
    const apply = () => {
      const t = state.settings.theme
      const dark =
        t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.classList.toggle('light', !dark)
    }
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [state.settings.theme])

  // --- акцентная палитра ---
  useEffect(() => {
    document.documentElement.dataset.accent = state.settings.accent || 'indigo'
  }, [state.settings.accent])

  // --- тики: счётчик автоблокировки + обновление TOTP + toasts ---
  useEffect(() => {
    const t = setInterval(() => {
      forceTick((n) => n + 1)
      const timeoutSec = state.settings.timeoutMin * 60
      const remaining = timeoutSec > 0 ? Math.max(0, timeoutSec - Math.floor((Date.now() - lastActive.current) / 1000)) : null
      set({ lockCountdown: remaining })
    }, 1000)
    return () => clearInterval(t)
  }, [state.settings.timeoutMin])

  // --- активность пользователя: сбрасываем таймер (и в main) ---
  useEffect(() => {
    const onActivity = () => {
      lastActive.current = Date.now()
      sv.activity.ping().catch(() => {})
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove']
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, onActivity))
  }, [])

  const value = useMemo(() => ({ state, set }), [state, set])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore вне StoreProvider')
  return ctx
}

// ============================================================================
// Действия (хелперы поверх store + API)
// ============================================================================
export function useActions() {
  const { state, set } = useStore()

  const toast = useCallback(
    (t: Omit<Toast, 'id'>, timeout = 3600) => {
      const id = toastSeq++
      set({ toasts: [...state.toasts, { ...t, id }] })
      if (timeout > 0) setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== id) }), timeout)
    },
    [state.toasts, set],
  )

  const dismissToast = useCallback(
    (id: number) => set({ toasts: state.toasts.filter((t) => t.id !== id) }),
    [state.toasts, set],
  )

  const boot = useCallback(async () => {
    const st = await sv.getState()
    set({
      dbReady: st.ready,
      dbMode: (st.dbMode as any) || null,
      metaPresent: st.metaPresent,
      bootError: st.error,
      settings: { ...state.settings, ...st.settings },
      dbConfig: { ...state.dbConfig, ...(st.db || {}) },
      profile: st.profile || null,
      sync: st.sync || undefined,
    })
    set({ phase: !st.ready ? 'dbSetup' : st.firstRun ? 'firstRun' : st.locked ? 'locked' : 'unlocked' })
    if (!st.locked && st.ready && !st.firstRun) {
      await loadAll()
    }
  }, [])

  async function loadAll(): Promise<void> {
    try {
      const items = await sv.vault.list(false)
      set({ items })
      if (state.selectedId) {
        sv.vault
          .get(state.selectedId)
          .then((d) => set({ detail: d }))
          .catch(() => {})
      }
    } catch (e) {
      // заблокировано — main сам переведёт
    }
  }

  const refresh = useCallback(loadAll, [state.selectedId])

  const connectDb = useCallback(async (cfg: DbConfig): Promise<DbResult> => {
    await sv.vault.lock() // сменили источник — старый ключ недействителен
    const r = await sv.db.connect(cfg)
    if (r.ok) {
      set({ dbReady: true, dbMode: (r.mode as any) || cfg.mode, metaPresent: !!r.firstRun ? false : true, bootError: null })
      set({ phase: r.firstRun ? 'firstRun' : 'locked', items: [], detail: null, selectedId: null })
    } else {
      set({ bootError: r.error || 'Ошибка подключения' })
    }
    return r
  }, [])

  const useDemo = useCallback(async (): Promise<DbResult> => {
    await sv.vault.lock()
    const r = await sv.db.useDemo()
    if (r.ok) {
      set({ dbReady: true, dbMode: 'demo', metaPresent: !!r.firstRun ? false : true, bootError: null })
      set({ phase: r.firstRun ? 'firstRun' : 'locked', items: [], detail: null, selectedId: null })
    }
    return r
  }, [])

  const syncNow = useCallback(async () => {
    const r = await sv.sync.now()
    const s = await sv.sync.status()
    set({ sync: s })
    return r
  }, [])

  const createMaster = useCallback(async (pw: string) => {
    const r = await sv.vault.initialize(pw)
    if (r.ok) {
      set({ metaPresent: true, phase: 'unlocked', items: [], detail: null, selectedId: null })
      await loadAll()
      toast({ kind: 'success', title: 'Хранилище создано' })
      return { ok: true }
    }
    return r
  }, [])

  const unlock = useCallback(async (pw: string) => {
    const r = await sv.vault.unlock(pw)
    if (r.ok) {
      set({ phase: 'unlocked' })
      await loadAll()
      set({ toasts: [] })
    }
    return r
  }, [])

  const lockNow = useCallback(async () => {
    await sv.vault.lock()
    set({ phase: 'locked', items: [], detail: null, selectedId: null, toasts: [], copyInfo: null })
  }, [])

  const select = useCallback(async (id: string) => {
    set({ selectedId: id, detail: null })
    try {
      const d = await sv.vault.get(id)
      set({ detail: d })
    } catch {
      set({ selectedId: null })
    }
  }, [])

  const createItem = useCallback(
    async (payload: Partial<VaultItem>) => {
      const { item } = await sv.vault.create(payload)
      await loadAll()
      set({ selectedId: item.id, detail: item })
      toast({ kind: 'success', title: 'Запись создана', desc: item.name })
    },
    [refresh],
  )

  const updateItem = useCallback(
    async (id: string, payload: Partial<VaultItem>) => {
      const { item } = await sv.vault.update(id, payload)
      await loadAll()
      set({ selectedId: id, detail: item })
      toast({ kind: 'success', title: 'Сохранено', desc: item.name })
    },
    [refresh],
  )

  const toggleFavorite = useCallback(
    async (id: string) => {
      const r = await sv.vault.toggleFavorite(id)
      set({ items: state.items.map((i) => (i.id === id ? { ...i, favorite: !i.favorite } : i)) })
      if (state.detail && state.detail.id === id) set({ detail: { ...state.detail, favorite: !state.detail.favorite } })
      return r.favorite
    },
    [state.items, state.detail],
  )

  const trashItem = useCallback(
    async (id: string) => {
      await sv.vault.trash(id)
      set({ items: state.items.filter((i) => i.id !== id) })
      if (state.selectedId === id) set({ selectedId: null, detail: null })
      toast({ kind: 'info', title: 'Перемещено в корзину' })
    },
    [state.items, state.selectedId],
  )

  const restoreItem = useCallback(
    async (id: string) => {
      await sv.vault.restore(id)
      await loadAll()
      toast({ kind: 'success', title: 'Запись восстановлена' })
    },
    [refresh],
  )

  const purgeItem = useCallback(
    async (id: string) => {
      await sv.vault.purge(id)
      set({ toasts: [] })
      await loadAll()
      toast({ kind: 'info', title: 'Запись удалена безвозвратно' })
    },
    [refresh],
  )

  const saveAppSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const r = await sv.app.saveApp(patch)
    set({ settings: { ...state.settings, ...patch } })
    return r
  }, [state.settings])

  const copyToClipboard = useCallback(
    async (text: string, label: string, clearSecOverride?: number) => {
      const clearSec = clearSecOverride ?? state.settings.bufferClearSec
      await sv.clipboard.copy(text, clearSec)
      set({ copyInfo: { key: Date.now(), label, startedAt: Date.now(), clearSec } })
      toast({ kind: 'copy', title: `${label} скопирован${label.endsWith('а') ? 'а' : ''}`, desc: 'Буфер очистится автоматически', expiresAt: Date.now() + clearSec * 1000, clearSec }, clearSec * 1000 + 1200)
    },
    [state.settings.bufferClearSec],
  )

  const clearClipboardNow = useCallback(async () => {
    await sv.clipboard.clear()
    set({ copyInfo: null })
  }, [])

  // --- профили (локальные хранилища) -------------------------------------
  // Переключение, создание и удаление профилей живут в main: он закрывает
  // соединение с базой и подключается по настройкам выбранного профиля.
  const switchProfile = useCallback(async (id: string) => {
    await sv.vault.lock()
    const r = await sv.profile.switch(id)
    await boot()
    return r
  }, [])

  const createProfile = useCallback(async (opts?: { name?: string; guest?: boolean }) => {
    await sv.vault.lock()
    const r = await sv.profile.create(opts)
    await boot()
    return r
  }, [])

  const renameProfile = useCallback(async (name: string, id?: string) => {
    const r = await sv.profile.rename(name, id)
    await boot()
    return r
  }, [])

  // «Чужой ПК»: при выходе профиль вместе с локальными данными удаляется
  const setGuestProfile = useCallback(async (guest: boolean) => {
    const r = await sv.profile.setGuest(guest)
    await boot()
    return r
  }, [])

  const removeProfile = useCallback(async (id?: string) => {
    const r = await sv.profile.remove(id)
    await boot()
    return r
  }, [])

  // стереть локальные данные: SQLite-копию и файл подключения (пароль в DPAPI)
  const wipeLocalData = useCallback(async (opts?: { keep?: string[] }) => {
    const r = await sv.profile.wipeLocal(opts)
    await boot()
    return r
  }, [])

  const quitApp = useCallback(() => sv.profile.quitWithWipe(), [])

  return {
    state,
    ...state,
    set,
    toast,
    dismissToast,
    boot,
    refresh,
    connectDb,
    useDemo,
    syncNow,
    createMaster,
    unlock,
    lockNow,
    select,
    createItem,
    updateItem,
    toggleFavorite,
    trashItem,
    restoreItem,
    purgeItem,
    saveAppSettings,
    copyToClipboard,
    clearClipboardNow,
    switchProfile,
    createProfile,
    renameProfile,
    setGuestProfile,
    removeProfile,
    wipeLocalData,
    quitApp,
  }
}
