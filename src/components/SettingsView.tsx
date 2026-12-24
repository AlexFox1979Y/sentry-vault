import React, { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ShieldCheck, Palette, Database, KeyRound, X, ChevronDown, AlertTriangle, Check, Loader2, Server, HardDrive, RefreshCw, CloudOff, Cloud, Puzzle, Copy, RotateCw, FolderOpen, Chrome, Globe, Compass, Flame, Download, Search, FileText, Tag, Info, Laptop, Plus, Pencil, Trash2, Eraser,
} from 'lucide-react'
import { Button, Field, IconButton, Modal, ModalHeader, Segmented, Toggle, StrengthBar, useAutoFocus } from '@/components/ui'
import { SkBrowserIcon } from '@/components/brand-icons'
import { AboutButton } from '@/components/AboutDialog'
import { useConfirm } from '@/components/Dialog'
import { useActions } from '@/store/store'
import { sv } from '@/lib/sv'
import type { BridgeInfo, DbConfig, ImportPreview, ImportSource, ProfileEntry, StorageMode } from '@/lib/types'
import { strength } from '@/lib/strength'

// Прямой установщик Pipe Browser с сайта разработчика
const PIPE_DOWNLOAD_URL = 'https://pipetalk.ru/Pipe-Setup.exe'

const ACCENTS: { value: string; label: string; from: string; to: string }[] = [
  { value: 'indigo', label: 'Индиго', from: '#6366f1', to: '#8b5cf6' },
  { value: 'violet', label: 'Фиолет', from: '#8b5cf6', to: '#d946ef' },
  { value: 'emerald', label: 'Изумруд', from: '#10b981', to: '#34d399' },
  { value: 'cyan', label: 'Циан', from: '#06b6d4', to: '#38bdf8' },
  { value: 'rose', label: 'Роза', from: '#f43f5e', to: '#ec4899' },
  { value: 'amber', label: 'Янтарь', from: '#f59e0b', to: '#fb923c' },
  { value: 'slate', label: 'Графит', from: '#64748b', to: '#475569' },
]

const MODE_LABEL: Record<string, string> = {
  sqlite: 'локальный SQLite',
  mysql: 'MySQL',
  sync: 'синхронизация SQLite ⇄ MySQL',
  demo: 'демо-режим',
}

const SYNC_MODES: { value: StorageMode; icon: React.ReactNode; title: string; desc: string }[] = [
  { value: 'sqlite', icon: <HardDrive size={16} />, title: 'Локально', desc: 'только SQLite на этом ПК' },
  { value: 'mysql', icon: <Server size={16} />, title: 'Только MySQL', desc: 'без локальной копии' },
  { value: 'sync', icon: <RefreshCw size={16} />, title: 'Синхронизация', desc: 'SQLite + MySQL' },
]

// Кнопки установки расширения; id совпадает с electron/lib/browsers.js
const BROWSER_BUTTONS: { id: string; name: string; icon: React.ReactNode }[] = [
  { id: 'chrome', name: 'Chrome', icon: <Chrome size={15} /> },
  { id: 'edge', name: 'Edge', icon: <Globe size={15} /> },
  { id: 'yandex', name: 'Яндекс', icon: <Compass size={15} /> },
  { id: 'firefox', name: 'Firefox', icon: <Flame size={15} /> },
]

function Section({ icon, title, children, desc }: { icon: React.ReactNode; title: string; children: React.ReactNode; desc?: string }) {
  return (
    <div className="glass rounded-2xl">
      <div className="flex items-center gap-2.5 border-b border-white/[.06] px-5 py-3.5">
        <span className="text-vault-300">{icon}</span>
        <h3 className="text-sm font-bold text-slate-100">{title}</h3>
      </div>
      {desc && <div className="px-5 pt-3 text-[11px] text-slate-500">{desc}</div>}
      <div className="space-y-4 px-5 py-4">{children}</div>
    </div>
  )
}

// Номер шага в диалоге установки расширения
function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-vault-500/15 text-[11px] font-bold text-vault-300">
        {n}
      </span>
      <span className="flex-1 leading-relaxed">{children}</span>
    </li>
  )
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field appearance-none pr-9"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
    </div>
  )
}

export function SettingsView({ onClose, onOpenAbout }: { onClose: () => void; onOpenAbout?: () => void }) {
  const {
    state, set, saveAppSettings, lockNow, toast, connectDb, refresh,
    switchProfile, createProfile, renameProfile, setGuestProfile, removeProfile, wipeLocalData,
  } = useActions()
  const confirm = useConfirm()
  const app = state.settings
  const prof = state.profile

  // хранилища: переименование и занятость операций
  const [profBusy, setProfBusy] = useState<string | null>(null)
  const [profRename, setProfRename] = useState<{ id: string; name: string } | null>(null)

  // секции
  const [mCur, setMCur] = useState('')
  const [mNew, setMNew] = useState('')
  const [mConf, setMConf] = useState('')
  const [mErr, setMErr] = useState<string | null>(null)
  const [mBusy, setMBusy] = useState(false)
  const mSt = useMemo(() => strength(mNew), [mNew])

  // БД
  const [dbCfg, setDbCfg] = useState<DbConfig>({
    mode: 'mysql', host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'sentry_vault', ssl: false,
  })
  // сохранённый пароль есть — показываем поле «заполненным точками» (сам пароль в рендерер не передаётся)
  const [hasSavedPassword, setHasSavedPassword] = useState(false)
  // пока пользователь не коснулся поля, при наличии сохранённого пароля показываем маску-«заполнение»
  const [pwTouched, setPwTouched] = useState(false)
  const [storageMode, setStorageMode] = useState<StorageMode>(state.dbMode || state.dbConfig?.mode || 'sqlite')
  const [dbTestBusy, setDbTestBusy] = useState(false)
  const [dbTestRes, setDbTestRes] = useState<{ ok: boolean; message?: string; error?: string } | null>(null)
  const [applyBusy, setApplyBusy] = useState(false)
  const refHost = useAutoFocus<HTMLInputElement>()

  // браузерное расширение (локальный мост)
  const [bridge, setBridge] = useState<BridgeInfo | null>(null)
  const [bridgeBusy, setBridgeBusy] = useState(false)
  // какие браузеры установлены и в какой сейчас идёт установка
  const [browsers, setBrowsers] = useState<Record<string, boolean>>({})
  const [installBusy, setInstallBusy] = useState<string | null>(null)
  // диалог с шагами установки: браузер, путь к расширению, адрес страницы
  const [installDialog, setInstallDialog] = useState<{
    id: string
    name: string
    path: string
    extUrl: string
    running: boolean
    launched: boolean
    navigated: boolean
    navCode: string
    permanent: boolean
    adminPrompt: boolean
    busy: boolean
  } | null>(null)
  const [copiedField, setCopiedField] = useState<'url' | 'path' | null>(null)

  // импорт паролей: источники, предпросмотр, мастер-пароль Firefox
  const [importSources, setImportSources] = useState<ImportSource[] | null>(null)
  const [importScanBusy, setImportScanBusy] = useState(false)
  const [importBusyId, setImportBusyId] = useState<string | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importSkipDup, setImportSkipDup] = useState(true)
  const [importCommitBusy, setImportCommitBusy] = useState(false)
  const [ffPwdFor, setFfPwdFor] = useState<ImportSource | null>(null)
  const [ffPwd, setFfPwd] = useState('')
  const [ffPwdErr, setFfPwdErr] = useState<string | null>(null)
  const [ffPwdBusy, setFfPwdBusy] = useState(false)

  // теги: сколько записей осталось без тегов
  const [tagBusy, setTagBusy] = useState(false)
  // версия для блока «О программе» (приходит из main-процесса)
  const [appVersion, setAppVersion] = useState<string | undefined>(undefined)
  React.useEffect(() => {
    let alive = true
    sv.about
      .info()
      .then((i) => alive && setAppVersion(i.version))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const untaggedCount = React.useMemo(
    () => (state.items || []).filter((i) => !i.tags || i.tags.length === 0).length,
    [state.items],
  )

  // --- хранилища (профили) ------------------------------------------------
  async function doSwitchProfile(id: string) {
    if (profBusy) return
    setProfBusy('switch')
    const r = await switchProfile(id)
    setProfBusy(null)
    if (!r.ok) toast({ kind: 'error', title: 'Не удалось открыть хранилище', desc: r.error })
  }

  async function doCreateProfile() {
    if (profBusy) return
    setProfBusy('create')
    await createProfile({ name: 'Новое хранилище' })
    setProfBusy(null)
  }

  async function doRemoveProfile(p: ProfileEntry) {
    if (profBusy) return
    const ok = await confirm({
      tone: 'danger',
      danger: true,
      title: `Удалить хранилище «${p.name}»?`,
      message: 'Локальные данные этого хранилища будут удалены с компьютера',
      detail: 'Удалённая база (MySQL) останется нетронутой.',
      confirmLabel: 'Удалить',
      cancelLabel: 'Отмена',
    })
    if (!ok) return
    setProfBusy('remove')
    const r = await removeProfile(p.id)
    setProfBusy(null)
    if (!r.ok) toast({ kind: 'error', title: 'Не удалось удалить хранилище', desc: r.error })
  }

  // Стираем только локальное: SQLite-копию и файл подключения с паролем к MySQL
  async function doWipeLocal() {
    if (profBusy) return
    const ok = await confirm({
      tone: 'warning',
      danger: true,
      title: 'Стереть локальные данные?',
      message: 'Локальная копия SQLite и сохранённые настройки подключения будут удалены',
      detail:
        'Будут удалены локальная копия SQLite и сохранённые настройки подключения (включая пароль к MySQL). ' +
        'Удалённая база останется нетронутой, но при следующем входе её нужно будет указать заново.',
      confirmLabel: 'Стереть',
      cancelLabel: 'Отмена',
    })
    if (!ok) return
    setProfBusy('wipe')
    const r = await wipeLocalData()
    setProfBusy(null)
    toast({
      kind: 'success',
      title: 'Локальные данные стёрты',
      desc: r.removed && r.removed.length ? r.removed.join(', ') : 'нечего было удалять',
    })
  }

  async function doGuest(v: boolean) {
    if (profBusy) return
    if (v) {
      const ok = await confirm({
        tone: 'warning',
        danger: true,
        title: 'Режим «Чужой ПК»',
        message: 'Локальные данные будут удалены при выходе',
        detail:
          'При закрытии приложения локальная база, настройки подключения и профиль будут удалены. ' +
          'Записи в удалённой базе (MySQL) останутся.',
        confirmLabel: 'Включить режим',
        cancelLabel: 'Отмена',
      })
      if (!ok) return
    }
    setProfBusy('guest')
    await setGuestProfile(v)
    setProfBusy(null)
    toast({
      kind: 'info',
      title: v ? 'Режим «Чужой ПК» включён' : 'Режим «Чужой ПК» выключен',
      desc: v ? 'При выходе локальные данные и профиль будут удалены' : undefined,
    })
  }

  async function saveProfileRename() {
    if (!profRename) return
    const name = profRename.name.trim()
    if (!name) return
    await renameProfile(name, profRename.id)
    setProfRename(null)
  }

  React.useEffect(() => {
    let alive = true
    const tick = () => {
      sv.bridge
        .info()
        .then((b) => alive && setBridge(b))
        .catch(() => {})
    }
    tick()
    const timer = setInterval(tick, 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  async function regenerateBridgeToken() {
    setBridgeBusy(true)
    try {
      const r = await sv.bridge.regenerateToken()
      if (r.ok) {
        const b = await sv.bridge.info()
        setBridge(b)
        toast({ kind: 'success', title: 'Ключ обновлён', desc: 'Вставьте новый ключ в настройках расширения' })
      }
    } finally {
      setBridgeBusy(false)
    }
  }

  async function copyBridgeToken() {
    if (!bridge?.token) return
    await sv.clipboard.copy(bridge.token, app.bufferClearSec)
    toast({ kind: 'success', title: 'Ключ скопирован', desc: 'Вставьте его в настройках расширения' })
  }

  async function openExtensionFolder() {
    const r = await sv.bridge.openExtensionFolder()
    if (!r.ok) toast({ kind: 'error', title: 'Не удалось открыть папку', desc: r.error || 'Расширение не найдено' })
  }

  // Открыть именно ту папку, которую нужно выбрать в браузере
  async function openInstallFolder() {
    if (!installDialog) return
    const r = await sv.bridge.openBrowserFolder(installDialog.id)
    if (!r.ok) toast({ kind: 'error', title: 'Не удалось открыть папку', desc: r.error || 'Файлы расширения не найдены' })
  }

  // Какие браузеры есть на компьютере — чтобы пометить отсутствующие
  React.useEffect(() => {
    let alive = true
    sv.bridge
      .browsers()
      .then((list) => {
        if (!alive) return
        const m: Record<string, boolean> = {}
        for (const b of list) m[b.id] = b.installed
        setBrowsers(m)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // Кнопка «установить»: сразу показываем окно с шагами (пока браузер ещё
  // запускается), затем дополняем его результатом. Порядок важен: запуск
  // браузера забирает фокус у приложения на несколько секунд, и анимация
  // появления окна замирала бы, если бы мы открывали его после.
  async function installBrowser(id: string, name: string) {
    setInstallBusy(id)
    setCopiedField(null)
    setInstallDialog({
      id,
      name,
      path: '',
      extUrl: '',
      running: false,
      launched: false,
      navigated: false,
      navCode: '',
      permanent: false,
      adminPrompt: false,
      busy: true,
    })
    try {
      const r = await sv.bridge.installExtension(id)
      if (!r.ok) {
        setInstallDialog(null)
        toast({
          kind: 'error',
          title: `Не удалось установить в ${name}`,
          desc: r.error || 'Браузер не найден на этом компьютере',
        })
        return
      }
      setInstallDialog({
        id,
        name,
        path: r.path || '',
        extUrl: r.extUrl || '',
        running: !!r.running,
        launched: !!r.launched,
        navigated: !!r.navigated,
        navCode: r.navCode || '',
        permanent: !!r.permanent,
        adminPrompt: !!r.adminPrompt,
        busy: false,
      })
    } catch (e) {
      setInstallDialog(null)
      toast({ kind: 'error', title: `Не удалось установить в ${name}`, desc: String((e as Error)?.message || e) })
    } finally {
      setInstallBusy(null)
    }
  }

  // Копирование адреса страницы расширений или пути к папке.
  // Это не секреты, поэтому буфер не очищаем.
  async function copyInstallValue(field: 'url' | 'path') {
    const value = field === 'url' ? installDialog?.extUrl : installDialog?.path
    if (!value) return
    await sv.clipboard.copy(value, 0)
    setCopiedField(field)
    setTimeout(() => setCopiedField(null), 1800)
  }

  // при входе в настройки подтягиваем сохранённый MySQL-конфиг (без пароля)
  React.useEffect(() => {
    if (state.dbConfig) {
      setDbCfg((c) => ({
        ...c,
        host: state.dbConfig.host || c.host,
        port: state.dbConfig.port || c.port,
        user: state.dbConfig.user || c.user,
        database: state.dbConfig.database || c.database,
        ssl: state.dbConfig.ssl || false,
      }))
      setHasSavedPassword(!!state.dbConfig.hasPassword)
      setStorageMode(state.dbMode || state.dbConfig.mode || 'sqlite')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function testDb() {
    setDbTestBusy(true)
    setDbTestRes(null)
    const r = await sv.db.test({ ...dbCfg, mode: 'mysql' })
    setDbTestRes({ ok: r.ok, message: r.error ? undefined : (r.message || 'Соединение успешно'), error: r.error })
    setDbTestBusy(false)
  }

  async function applyStorage() {
    setApplyBusy(true)
    setDbTestRes(null)
    const r = await connectDb({ ...dbCfg, mode: storageMode })
    setApplyBusy(false)
    if (r.ok) {
      setHasSavedPassword(true)
      toast({ kind: 'success', title: 'Хранилище переключено', desc: MODE_LABEL[storageMode] })
    } else {
      setDbTestRes({ ok: false, error: r.error || 'Ошибка подключения' })
    }
  }

  async function changeMaster() {
    setMErr(null)
    if (mNew.length < 8) { setMErr('Новый пароль должен быть не короче 8 символов'); return }
    if (mNew !== mConf) { setMErr('Пароли не совпадают'); return }
    setMBusy(true)
    const r = await sv.vault.changeMaster(mCur, mNew)
    setMBusy(false)
    if (!r.ok) { setMErr(r.message || 'Ошибка'); return }
    toast({ kind: 'success', title: 'Мастер-пароль изменён', desc: 'Все данные перешифрованы' })
    setMCur(''); setMNew(''); setMConf('')
  }

  function cancelImport() {
    if (importPreview?.sessionId) sv.import.cancel(importPreview.sessionId)
    setImportPreview(null)
  }

  async function scanImports() {
    setImportScanBusy(true)
    try {
      const r = await sv.import.scan()
      setImportSources(r.sources || [])
    } catch (e) {
      toast({ kind: 'error', title: 'Не удалось найти пароли', desc: String((e as Error)?.message || e) })
    } finally {
      setImportScanBusy(false)
    }
  }

  // Открыть предпросмотр. Если профиль Firefox под мастер-паролем — просим его.
  async function openPreview(source: ImportSource, password?: string) {
    const r = await sv.import.preview(source.id, password ? { password } : {})
    if (r.ok) {
      setImportPreview(r)
      setImportSkipDup(true)
      return true
    }
    if (r.needPassword) {
      setFfPwdFor(source)
      setFfPwd('')
      setFfPwdErr(null)
      return false
    }
    if (!r.canceled) {
      toast({ kind: 'error', title: 'Импорт недоступен', desc: r.error || 'Не удалось прочитать пароли' })
    }
    return false
  }

  async function startImport(source: ImportSource) {
    setImportBusyId(source.id)
    try {
      await openPreview(source)
    } finally {
      setImportBusyId(null)
    }
  }

  async function submitFfPassword() {
    if (!ffPwdFor) return
    setFfPwdBusy(true)
    setFfPwdErr(null)
    const r = await sv.import.preview(ffPwdFor.id, { password: ffPwd })
    setFfPwdBusy(false)
    if (r.ok) {
      setFfPwdFor(null)
      setFfPwd('')
      setImportPreview(r)
      setImportSkipDup(true)
      return
    }
    setFfPwdErr(r.error || 'Неверный мастер-пароль Firefox')
  }

  async function pickCsvImport() {
    setImportBusyId('csv')
    try {
      const r = await sv.import.previewCsv()
      if (r.ok) {
        setImportPreview(r)
        setImportSkipDup(true)
      } else if (!r.canceled) {
        toast({ kind: 'error', title: 'Не удалось прочитать CSV', desc: r.error || 'Неизвестная ошибка' })
      }
    } finally {
      setImportBusyId(null)
    }
  }

  async function commitImport() {
    if (!importPreview?.sessionId) return
    setImportCommitBusy(true)
    const r = await sv.import.commit(importPreview.sessionId, { skipDuplicates: importSkipDup })
    setImportCommitBusy(false)
    if (!r.ok) {
      toast({ kind: 'error', title: 'Импорт не выполнен', desc: r.error || 'Ошибка записи' })
      return
    }
    const tag = r.tag || importPreview.tag || ''
    const srcTitle = importPreview.source?.title || ''
    setImportPreview(null)
    toast({
      kind: 'success',
      title: `Импортировано: ${r.created ?? 0}`,
      desc: [tag ? `тег «${tag}»` : '', srcTitle, r.skipped ? `пропущено ${r.skipped}` : '']
        .filter(Boolean)
        .join(' · '),
    })
    await refresh()
    onClose()
  }

  const importToCreate = importPreview
    ? Math.max(0, (importPreview.total || 0) - (importSkipDup ? importPreview.duplicates || 0 : 0))
    : 0

  // Проставить тег всем записям, где тегов нет
  async function fillTags() {
    setTagBusy(true)
    try {
      const r = await sv.vault.fillTags('без тега')
      if (!r.ok) {
        toast({ kind: 'error', title: 'Не удалось проставить теги' })
        return
      }
      if (!r.updated) {
        toast({ kind: 'info', title: 'Записей без тега нет' })
        return
      }
      toast({
        kind: 'success',
        title: `Проставлен тег «${r.tag}»`,
        desc: `Обновлено записей: ${r.updated}`,
      })
      await refresh()
    } catch (e) {
      toast({ kind: 'error', title: 'Ошибка', desc: String((e as Error)?.message || e) })
    } finally {
      setTagBusy(false)
    }
  }

  function browserIcon(id: string) {
    if (id === 'firefox') return <Flame size={15} />
    if (id === 'chrome') return <Chrome size={15} />
    if (id === 'edge') return <Globe size={15} />
    if (id === 'yandex') return <Compass size={15} />
    if (id === 'csv') return <FileText size={15} />
    return <Download size={15} />
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="absolute inset-0 z-10 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-white/[.07] bg-white/[.02] px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
          <Palette size={17} className="text-vault-300" /> Настройки
        </h2>
        <IconButton onClick={onClose} title="Закрыть"><X size={18} /></IconButton>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto grid max-w-3xl gap-5 lg:grid-cols-2">
          {/* Безопасность */}
          <Section icon={<ShieldCheck size={17} />} title="Безопасность">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-400">Автоблокировка</span>
              <Select
                value={String(app.timeoutMin)}
                onChange={(v) => saveAppSettings({ timeoutMin: Number(v) })}
                options={[
                  { value: '1', label: 'Через 1 минуту' },
                  { value: '5', label: 'Через 5 минут' },
                  { value: '15', label: 'Через 15 минут' },
                  { value: '60', label: 'Через 1 час' },
                  { value: '0', label: 'Не блокировать автоматически' },
                ]}
              />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-400">Авто-очистка буфера обмена</span>
              <Select
                value={String(app.bufferClearSec)}
                onChange={(v) => saveAppSettings({ bufferClearSec: Number(v) })}
                options={[
                  { value: '10', label: 'Через 10 секунд' },
                  { value: '30', label: 'Через 30 секунд' },
                  { value: '60', label: 'Через 1 минуту' },
                  { value: '120', label: 'Через 2 минуты' },
                ]}
              />
            </div>
            <Toggle
              checked={app.hidePasswordsByDefault}
              onChange={(v) => saveAppSettings({ hidePasswordsByDefault: v })}
              label="Скрывать пароли по умолчанию"
              desc="Пароли маскируются, пока вы их явно не покажете"
            />
            <Toggle
              checked={app.lockOnBlur}
              onChange={(v) => saveAppSettings({ lockOnBlur: v })}
              label="Блокировать при потере фокуса"
              desc="Хранилище закроется, когда вы переключитесь на другое окно"
            />
            <Button variant="outline" className="w-full" onClick={lockNow}>
              <ShieldCheck size={15} /> Заблокировать сейчас
            </Button>
          </Section>

          {/* Оформление */}
          <Section icon={<Palette size={17} />} title="Внешний вид">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-400">Тема</span>
              <Segmented
                value={app.theme}
                onChange={(v) => saveAppSettings({ theme: v })}
                options={[
                  { value: 'dark', label: 'Тёмная' },
                  { value: 'light', label: 'Светлая' },
                  { value: 'system', label: 'Системная' },
                ]}
                className="w-full"
              />
            </div>
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-400">Акцент</span>
              <div className="flex flex-wrap gap-2">
                {ACCENTS.map((a) => (
                  <button
                    key={a.value}
                    title={a.label}
                    onClick={() => saveAppSettings({ accent: a.value })}
                    className={`h-7 w-7 rounded-full transition-all ${
                      (app.accent || 'indigo') === a.value
                        ? 'ring-2 ring-white/70 ring-offset-2 ring-offset-transparent'
                        : 'hover:scale-110'
                    }`}
                    style={{ background: `linear-gradient(135deg, ${a.from}, ${a.to})` }}
                  />
                ))}
              </div>
            </div>
            <Toggle
              checked={app.compactList}
              onChange={(v) => saveAppSettings({ compactList: v })}
              label="Компактный список"
              desc="Меньше отступов между записями"
            />
            <Toggle
              checked={app.closeToTray !== false}
              onChange={(v) => saveAppSettings({ closeToTray: v })}
              label="Закрывать в трей"
              desc="Окно скрывается, а автозаполнение в браузере продолжает работать. Полный выход — в меню значка трея"
            />
          </Section>

          {/* Мастер-пароль */}
          <Section icon={<KeyRound size={17} />} title="Смена мастер-пароля">
            <Field label="Текущий пароль">
              <input type="password" className="field mono" value={mCur} onChange={(e) => setMCur(e.target.value)} placeholder="••••••••" />
            </Field>
            <Field label="Новый пароль" hint={mSt.label}>
              <input type="password" className="field mono" value={mNew} onChange={(e) => setMNew(e.target.value)} placeholder="••••••••" />
              <div className="mt-2"><StrengthBar score={mSt.score} /></div>
            </Field>
            <Field label="Повторите новый пароль">
              <input type="password" className="field mono" value={mConf} onChange={(e) => setMConf(e.target.value)} placeholder="••••••••" />
            </Field>
            {mErr && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <AlertTriangle size={13} /> {mErr}
              </div>
            )}
            <Button variant="soft" onClick={changeMaster} disabled={mBusy || !mCur || !mNew || !mConf}>
              {mBusy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {mBusy ? 'Перешифровываем…' : 'Сменить пароль'}
            </Button>
          </Section>

          {/* База данных */}
          <Section
            icon={<Database size={17} />}
            title="Хранилище"
            desc="Где хранить данные. При смене источника хранилище блокируется — войдите тем же мастер-паролем."
          >
            <div className="grid grid-cols-1 gap-2">
              {SYNC_MODES.map((m) => (
                <button
                  key={m.value}
                  onClick={() => setStorageMode(m.value)}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                    storageMode === m.value
                      ? 'border-vault-500/60 bg-vault-500/15 text-slate-100'
                      : 'border-white/10 bg-white/[.03] text-slate-400 hover:bg-white/[.06]'
                  }`}
                >
                  <span className={`shrink-0 ${storageMode === m.value ? 'text-vault-300' : ''}`}>{m.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold">{m.title}</span>
                    <span className="block text-[11px] leading-tight opacity-70">{m.desc}</span>
                  </span>
                  {storageMode === m.value && <Check size={15} className="shrink-0 text-vault-300" />}
                </button>
              ))}
            </div>

            {storageMode === 'sqlite' ? (
              <div className="flex items-start gap-2 rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-xs text-slate-400">
                <HardDrive size={14} className="mt-0.5 shrink-0 text-vault-300" />
                <span>Данные будут храниться только в локальном файле SQLite. Сетевое подключение не требуется.</span>
              </div>
            ) : (
              <div className="space-y-3 border-t border-white/[.06] pt-3">
                {storageMode === 'sync' && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-vault-500/20 bg-vault-500/10 p-3 text-xs text-slate-300">
                    <RefreshCw size={14} className="mt-0.5 shrink-0 text-vault-300" />
                    <span>
                      Офлайн-первый режим: работа всегда идёт с локальным SQLite, изменения автоматически переносятся
                      в MySQL при наличии связи (и обратно). При отсутствии сети ничего не теряется.
                    </span>
                  </div>
                )}
                <Field label="Хост">
                  <input ref={refHost} className="field mono" value={dbCfg.host} onChange={(e) => setDbCfg({ ...dbCfg, host: e.target.value })} />
                </Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Порт"><input className="field mono" type="number" value={dbCfg.port} onChange={(e) => setDbCfg({ ...dbCfg, port: Number(e.target.value) })} /></Field>
                  <div className="col-span-2">
                    <Field label="База данных"><input className="field mono" value={dbCfg.database} onChange={(e) => setDbCfg({ ...dbCfg, database: e.target.value })} /></Field>
                  </div>
                </div>
                <Field label="Пользователь"><input className="field" value={dbCfg.user} onChange={(e) => setDbCfg({ ...dbCfg, user: e.target.value })} /></Field>
                <Field label="Пароль">
                  <input
                    type="password"
                    className="field"
                    value={!pwTouched && hasSavedPassword ? '••••••••' : dbCfg.password}
                    onFocus={() => { if (!pwTouched && hasSavedPassword) { setPwTouched(true) } }}
                    onChange={(e) => { setPwTouched(true); setDbCfg({ ...dbCfg, password: e.target.value }) }}
                    placeholder={pwTouched ? 'новый пароль (необязательно)' : (hasSavedPassword ? '••••••••' : 'пароль от MySQL')}
                  />
                </Field>
                <label className="flex items-center gap-2 text-xs text-slate-400">
                  <input type="checkbox" className="h-4 w-4 accent-vault-500" checked={dbCfg.ssl} onChange={(e) => setDbCfg({ ...dbCfg, ssl: e.target.checked })} />
                  SSL/TLS
                </label>

                {dbTestRes && (
                  <div className={`flex items-start gap-1.5 rounded-lg border px-3 py-2 text-xs ${dbTestRes.ok ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/25 bg-rose-500/10 text-rose-300'}`}>
                    {dbTestRes.ok ? <Check size={13} className="mt-0.5" /> : <AlertTriangle size={13} className="mt-0.5" />}
                    <span className="break-all">{dbTestRes.ok ? dbTestRes.message : dbTestRes.error}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={testDb} disabled={dbTestBusy}>
                    {dbTestBusy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                    Проверить
                  </Button>
                  <Button onClick={applyStorage} disabled={applyBusy || !dbCfg.host || !dbCfg.database || !dbCfg.user}>
                    {applyBusy ? <Loader2 size={15} className="animate-spin" /> : storageMode === 'sync' ? <RefreshCw size={15} /> : <Server size={15} />}
                    Применить
                  </Button>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Таблицы создаются автоматически (префикс sv_). Пароль БД хранится в системном хранилище Windows (DPAPI).
                </p>
              </div>
            )}

            {/* Статус синхронизации */}
            {state.sync?.mode === 'sync' && (
              <div className="space-y-2 rounded-xl border border-white/[.07] bg-white/[.03] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Синхронизация</span>
                  <span className={`flex items-center gap-1.5 font-medium ${
                    state.sync.conflict ? 'text-rose-400' : state.sync.mysqlUp ? 'text-emerald-400' : 'text-amber-400'
                  }`}>
                    {state.sync.conflict ? <><AlertTriangle size={13} /> конфликт</> : state.sync.syncing ? <><Loader2 size={13} className="animate-spin" /> идёт…</> : state.sync.mysqlUp ? <><Cloud size={13} /> на связи</> : <><CloudOff size={13} /> офлайн</>}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{state.sync.lastSyncAt ? `Последняя: ${new Date(state.sync.lastSyncAt).toLocaleTimeString('ru')}` : 'Ещё не синхронизировалось'}</span>
                  {state.sync.pendingChanges && !state.sync.syncing && (
                    <button className="font-semibold text-vault-300 hover:text-vault-200" onClick={() => sv.sync.now()}>
                      отправить сейчас
                    </button>
                  )}
                </div>
                {state.sync.lastError && (
                  <div className="break-all text-[11px] text-amber-400/90">{state.sync.lastError}</div>
                )}
              </div>
            )}
          </Section>

          {/* Импорт паролей */}
          <Section
            icon={<Download size={17} />}
            title="Импорт паролей"
            desc="Перенос сохранённых паролей из браузера или CSV-файла. Всё выполняется локально: пароли расшифровываются на этом компьютере и сразу шифруются в хранилище. Каждая запись получает тег с названием браузера."
          >
            {!importSources ? (
              <Button variant="outline" className="w-full" onClick={scanImports} disabled={importScanBusy}>
                {importScanBusy ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                {importScanBusy ? 'Ищем сохранённые пароли…' : 'Найти пароли в браузерах'}
              </Button>
            ) : importSources.length === 0 ? (
              <div className="flex items-start gap-2 rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-xs text-slate-400">
                <FileText size={14} className="mt-0.5 shrink-0 text-vault-300" />
                <span>
                  Сохранённых паролей в браузерах не найдено. Можно перенести их из CSV-файла — его умеет делать
                  экспорт паролей в любом браузере и менеджере.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {importSources.map((src) => (
                  <div
                    key={src.id}
                    className="flex items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.03] p-3"
                  >
                    <span className="shrink-0 text-vault-300">{browserIcon(src.browser)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-slate-100">{src.title}</span>
                      <span className="block truncate text-[11px] text-slate-500" title={src.profile}>
                        {src.count} {src.count === 1 ? 'запись' : src.count < 5 ? 'записи' : 'записей'}
                        {src.supported ? ` · ${src.profile}` : ' · новая защита'}
                      </span>
                    </span>
                    {src.supported ? (
                      <Button
                        variant="soft"
                        className="shrink-0 px-3 py-1.5 text-[12px]"
                        onClick={() => startImport(src)}
                        disabled={!!importBusyId}
                      >
                        {importBusyId === src.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                        Импортировать
                      </Button>
                    ) : (
                      <span className="shrink-0 text-right text-[11px] leading-tight text-amber-400/90">
                        только через CSV
                      </span>
                    )}
                  </div>
                ))}
                <button
                  className="text-[11px] font-semibold text-vault-300 hover:text-vault-200"
                  onClick={scanImports}
                  disabled={importScanBusy}
                >
                  обновить список
                </button>
              </div>
            )}

            {importSources && importSources.some((s) => !s.supported) && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-200/90">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  Chrome и Edge новых версий шифруют пароли системным ключом, недоступным другим программам.
                  Экспортируйте их в CSV (Настройки → Пароли → Экспорт) и импортируйте файл ниже.
                </span>
              </div>
            )}

            <Button variant="outline" className="w-full" onClick={pickCsvImport} disabled={!!importBusyId}>
              {importBusyId === 'csv' ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
              Импорт из CSV-файла
            </Button>
          </Section>

          {/* Теги */}
          <Section
            icon={<Tag size={17} />}
            title="Теги"
            desc="Записям без тегов можно проставить один общий тег — так они не теряются в общем списке и их видно в фильтре."
          >
            <div className="flex items-center justify-between rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-2.5">
              <span className="text-xs font-medium text-slate-300">Записей без тега</span>
              <span className={`mono text-xs font-semibold ${untaggedCount ? 'text-amber-300' : 'text-emerald-400'}`}>
                {untaggedCount}
              </span>
            </div>
            <Button variant="outline" className="w-full" onClick={fillTags} disabled={tagBusy || !untaggedCount}>
              {tagBusy ? <Loader2 size={15} className="animate-spin" /> : <Tag size={15} />}
              {tagBusy ? 'Проставляем…' : 'Проставить тег «без тега»'}
            </Button>
          </Section>

          {/* Браузерное расширение */}
          <Section
            icon={<Puzzle size={17} />}
            title="Автозаполнение в браузере"
            desc="Кнопка «Открыть сайт» открывает страницу и подставляет логин и пароль через расширение Sentry Vault."
          >
            <div className="flex items-center justify-between rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <span className={`h-2 w-2 rounded-full ${bridge?.running ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                {bridge?.running ? 'Мост работает' : 'Мост выключен'}
              </span>
              <span className="mono text-[11px] text-slate-500">
                {bridge?.running ? `127.0.0.1:${bridge.port}` : '—'}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <span className={`h-2 w-2 rounded-full ${bridge?.extensionSeen ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                {bridge?.extensionSeen ? 'Расширение подключено' : 'Расширение не подключено'}
              </span>
              <span className="text-[11px] text-slate-500">
                {bridge?.extensionSeen ? 'готово к автозаполнению' : 'см. шаги ниже'}
              </span>
            </div>

            <Field label="Ключ доступа">
              <div className="flex gap-2">
                <input
                  className="field mono flex-1 truncate text-[11px]"
                  readOnly
                  value={bridge?.token || ''}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <IconButton title="Скопировать ключ" className="shrink-0 border border-white/10" onClick={copyBridgeToken}>
                  <Copy size={15} />
                </IconButton>
                <IconButton title="Новый ключ" className="shrink-0 border border-white/10" onClick={regenerateBridgeToken}>
                  {bridgeBusy ? <Loader2 size={15} className="animate-spin" /> : <RotateCw size={15} />}
                </IconButton>
              </div>
            </Field>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-300">Установить расширение</div>
              <div className="grid grid-cols-2 gap-2">
                {BROWSER_BUTTONS.map((b) => {
                  const missing = browsers[b.id] === false
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={installBusy === b.id || missing}
                      onClick={() => installBrowser(b.id, b.name)}
                      title={missing ? `${b.name} не найден на этом компьютере` : `Установить в ${b.name}`}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors disabled:opacity-60 ${
                        missing
                          ? 'border-white/[.06] bg-white/[.02] text-slate-500'
                          : 'border-white/10 bg-white/[.04] text-slate-200 hover:border-vault-500/50 hover:bg-white/[.07]'
                      }`}
                    >
                      <span className={missing ? 'text-slate-600' : 'text-vault-300'}>{b.icon}</span>
                      <span className="flex-1 truncate">{b.name}</span>
                      {installBusy === b.id ? (
                        <Loader2 size={14} className="animate-spin text-vault-300" />
                      ) : missing ? (
                        <span className="text-[10px] text-slate-600">не найден</span>
                      ) : (
                        <Download size={13} className="text-slate-500" />
                      )}
                    </button>
                  )
                })}
              </div>
              <div className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                Кнопка запускает браузер и сама открывает страницу расширений, путь к папке кладётся в буфер. В Chrome,
                Edge и Яндексе остаётся включить «Режим разработчика» и нажать «Загрузить распакованное» — расширение
                сохранится после перезапуска.
              </div>
              {/* Pipe Browser работает с Sentry Vault сам — расширение ему не нужно */}
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-2.5">
                <span className={`shrink-0 ${browsers['skbrowser'] === false ? 'text-slate-600' : 'text-vault-300'}`}>
                  <SkBrowserIcon size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className={`text-xs font-medium ${browsers['skbrowser'] === false ? 'text-slate-500' : 'text-slate-300'}`}>
                    Pipe Browser
                  </div>
                  <div className="text-[10px] leading-tight text-slate-500">
                    {browsers['skbrowser'] === false
                      ? 'не найден на этом компьютере'
                      : 'поддержка встроена, расширение не нужно'}
                  </div>
                </div>
                {browsers['skbrowser'] === false && (
                  <button
                    type="button"
                    onClick={() => sv.shell.open(PIPE_DOWNLOAD_URL)}
                    title="Скачать и установить Pipe Browser с pipetalk.ru"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-vault-500/40 bg-vault-500/10 px-2.5 py-1.5 text-[11px] font-medium text-vault-200 transition-colors hover:border-vault-400/60 hover:bg-vault-500/20 hover:text-white"
                  >
                    <Download size={12} /> Скачать
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-[11px] leading-relaxed text-slate-400">
              <div className="mb-1 font-semibold text-slate-300">Как подключить</div>
              <ol className="list-decimal space-y-1 pl-4">
                <li>Нажмите кнопку браузера выше — он запустится, страница расширений откроется сама, путь к папке попадёт в буфер.</li>
                <li>Chrome / Edge / Яндекс: включите «Режим разработчика» → «Загрузить распакованное» → вставьте путь (Ctrl+V).</li>
                <li>Firefox: на странице <span className="mono">about:debugging</span> нажмите «Загрузить временное дополнение» и выберите <span className="mono">manifest.json</span> (путь в буфере).</li>
                <li>
                  Pipe Browser: если его нет —{' '}
                  <button type="button" onClick={() => sv.shell.open(PIPE_DOWNLOAD_URL)} className="text-vault-300 underline decoration-vault-400/40 underline-offset-2 transition-colors hover:text-vault-200">
                    скачайте с pipetalk.ru
                  </button>
                  ; расширение не нужно — автозаполнение уже встроено в браузер.
                </li>
                <li>Откройте настройки расширения и вставьте ключ доступа выше.</li>
              </ol>
              <div className="mt-2 text-amber-400/80">
                Firefox ставит неподписанное расширение только на время работы: после закрытия браузера дополнение
                исчезает. Пока его нет, «Открыть сайт» копирует пароль в буфер — вставьте его в форму через Ctrl+V.
              </div>
            </div>

            <Button variant="outline" className="w-full" onClick={openExtensionFolder}>
              <FolderOpen size={15} /> Открыть папку расширения
            </Button>
          </Section>
        </div>

        {/* Диалог установки расширения: шаги + путь */}
        <Modal open={!!installDialog} onClose={() => setInstallDialog(null)} width="max-w-lg">
          {installDialog && (
            <>
              <ModalHeader
                title={`Установка в ${installDialog.name}`}
                subtitle={
                  installDialog.busy
                    ? 'Запускаем браузер и открываем страницу расширений…'
                    : installDialog.id === 'firefox'
                      ? installDialog.permanent
                        ? 'Расширение установлено в Firefox навсегда'
                        : 'Firefox уже открыт на странице отладки дополнений'
                      : installDialog.navigated
                        ? `Страница расширений открыта в ${installDialog.name}`
                        : `${installDialog.name} открыт — вставьте адрес страницы расширений из поля ниже`
                }
                onClose={() => setInstallDialog(null)}
              />
              {installDialog.busy ? (
                <div className="flex items-center gap-3 px-6 py-10 text-[13px] text-slate-400">
                  <Loader2 size={18} className="shrink-0 animate-spin text-vault-300" />
                  Запускаем {installDialog.name} и открываем страницу расширений. Это занимает несколько секунд.
                </div>
              ) : (
              <div className="space-y-4 px-6 py-5">
                {installDialog.id === 'firefox' && installDialog.permanent && (
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[.07] p-3 text-[12px] leading-relaxed text-emerald-300/90">
                    Расширение Sentry Vault установлено постоянно и останется после закрытия и перезапуска Firefox.
                    {installDialog.running
                      ? ' Перезапустите Firefox, чтобы он применил установку.'
                      : ' Оно уже доступно на панели расширений.'}
                  </div>
                )}

                {!(installDialog.id === 'firefox' && installDialog.permanent) && (
                <ol className="space-y-3 text-[13px] text-slate-300">
                  {installDialog.id === 'firefox' ? (
                    <>
                      <Step n={1}>
                        В открывшемся Firefox перейдите на вкладку{' '}
                        <span className="mono text-[11px] text-slate-200">about:debugging#/runtime/this-firefox</span>{' '}
                        (если её нет — откройте вручную).
                      </Step>
                      <Step n={2}>Нажмите «Загрузить временное дополнение».</Step>
                      <Step n={3}>
                        Выберите файл{' '}
                        <span className="mono text-[11px] text-slate-200">manifest.json</span> по пути ниже — он уже в
                        буфере обмена.
                      </Step>
                    </>
                  ) : (
                    <>
                      {installDialog.navigated ? (
                        <Step n={1}>
                          Страница расширений уже открыта в {installDialog.name}. Включите «Режим разработчика».
                        </Step>
                      ) : (
                        <Step n={1}>
                          В {installDialog.name} нажмите <span className="text-slate-200">Ctrl+L</span>, затем{' '}
                          <span className="text-slate-200">Ctrl+V</span> и <span className="text-slate-200">Enter</span> —
                          адрес страницы расширений скопирован ниже. Включите «Режим разработчика».
                        </Step>
                      )}
                      <Step n={2}>
                        Нажмите «Загрузить распакованное». В окне выбора папки вставьте путь к папке в адресную строку
                        или в поле «Имя файла» (<span className="text-slate-200">Ctrl+V</span>) и нажмите{' '}
                        <span className="text-slate-200">Enter</span> — окно перейдёт в нужную папку. Затем{' '}
                        <span className="text-slate-200">«Выбрать папку»</span>. Папку «Загрузки», которую браузер
                        показывает по умолчанию, не выбирайте.
                      </Step>
                      <Step n={3}>
                        Откройте настройки расширения Sentry Vault и вставьте ключ доступа из этого окна настроек.
                      </Step>
                    </>
                  )}
                </ol>
                )}

                {installDialog.id !== 'firefox' && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Папка расширения
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-white/[.08] bg-white/[.03] p-2">
                      <span className="mono flex-1 select-all break-all text-[11px] leading-snug text-slate-300">
                        {installDialog.path || '—'}
                      </span>
                      <Button
                        variant="soft"
                        className="shrink-0 px-2.5 py-1.5 text-[11px]"
                        onClick={() => copyInstallValue('path')}
                        disabled={!installDialog.path}
                      >
                        {copiedField === 'path' ? <Check size={13} /> : <Copy size={13} />}
                        {copiedField === 'path' ? 'Скопировано' : 'Копировать'}
                      </Button>
                    </div>
                    <div className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                      Путь копируется кнопкой — вставляйте его прямо в окно выбора папки.
                    </div>
                  </div>
                )}

                {installDialog.id === 'firefox' && !installDialog.permanent && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Файл расширения
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-white/[.08] bg-white/[.03] p-2">
                      <span className="mono flex-1 select-all break-all text-[11px] leading-snug text-slate-300">
                        {installDialog.path || '—'}
                      </span>
                      <Button
                        variant="soft"
                        className="shrink-0 px-2.5 py-1.5 text-[11px]"
                        onClick={() => copyInstallValue('path')}
                        disabled={!installDialog.path}
                      >
                        {copiedField === 'path' ? <Check size={13} /> : <Copy size={13} />}
                        {copiedField === 'path' ? 'Скопировано' : 'Копировать'}
                      </Button>
                    </div>
                  </div>
                )}

                {!(installDialog.id === 'firefox' && installDialog.permanent) && (
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/[.07] p-3 text-[11px] leading-relaxed text-amber-300/90">
                    {installDialog.id === 'firefox'
                      ? 'Firefox ставит неподписанные расширения только временно — после закрытия браузера дополнение исчезает и его нужно загрузить заново. Пока расширение не загружено, кнопка «Открыть сайт» копирует пароль в буфер: вставьте его в форму через Ctrl+V.'
                      : 'Chrome, Edge и Яндекс не ставят распакованные расширения сами. «Загрузить распакованное» нажимается один раз вручную — дальше расширение сохраняется после перезапуска.'}
                  </div>
                )}

                {installDialog.id !== 'firefox' && (
                  <details className="rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-[11px] leading-relaxed text-slate-400">
                    <summary className="cursor-pointer select-none font-semibold text-slate-300">
                      Если браузер пишет ошибку загрузки
                    </summary>
                    <div className="mt-2">
                      «Manifest file is missing» или «Cannot load extension with file or directory name …» значит, что
                      выбрана не та папка (например, «Загрузки»). Нажмите в браузере «Повторить», вставьте путь из поля
                      выше и нажмите Enter. В папке должен лежать{' '}
                      <span className="mono text-[11px] text-slate-300">manifest.json</span>. Если вставка не сработала —
                      нажмите «Открыть папку» и скопируйте путь из адресной строки Проводника.
                    </div>
                  </details>
                )}

                {!installDialog.navigated && installDialog.id !== 'firefox' && (                  <div className="rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-[11px] leading-relaxed text-slate-400">
                    Страницу расширений открыть автоматически не удалось
                    {installDialog.navCode === 'blocked' ? ' — автоматизация заблокирована антивирусом' : ''}
                    {installDialog.navCode === 'no-window' ? ' — браузер свёрнут в трей или не показал окно' : ''}
                    {installDialog.navCode === 'no-focus' ? ' — не удалось переключить фокус на браузер' : ''}
                    {installDialog.navCode === 'not-opened' ? ' — адрес не успел открыться, попробуйте ещё раз' : ''}
                    . Адрес уже в буфере: Ctrl+L → Ctrl+V → Enter.
                  </div>
                )}
              </div>
              )}

              <div className="flex flex-wrap gap-2 border-t border-white/[.08] px-6 py-4">
                <Button variant="outline" className="flex-1" onClick={openInstallFolder} disabled={installDialog.busy}>
                  <FolderOpen size={15} /> Открыть папку
                </Button>
                <Button className="flex-1" onClick={() => setInstallDialog(null)} disabled={installDialog.busy}>
                  Готово
                </Button>
              </div>
            </>
          )}
        </Modal>

        {/* Предпросмотр импорта: имена, логины и домены — без паролей */}
        <Modal open={!!importPreview} onClose={cancelImport} width="max-w-xl">
          {importPreview && (
            <>
              <ModalHeader
                title={`Импорт: ${importPreview.source?.title || 'браузер'}`}
                subtitle={`Найдено ${importPreview.total ?? 0} записей${
                  importPreview.duplicates ? `, из них ${importPreview.duplicates} уже есть в хранилище` : ''
                }`}
                onClose={cancelImport}
              />

              <div className="space-y-3 px-6 py-4">
                <div className="flex items-center gap-2 rounded-xl border border-vault-500/25 bg-vault-500/10 px-3 py-2.5 text-xs text-vault-200">
                  <Download size={14} className="shrink-0" />
                  <span>
                    Записи получат тег{' '}
                    <span className="rounded-md bg-vault-500/20 px-1.5 py-0.5 font-semibold text-vault-100">
                      {importPreview.tag || 'Импорт'}
                    </span>{' '}
                    — их можно будет отфильтровать по источнику.
                  </span>
                </div>

                {importPreview.skippedAppBound ? (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-200/90">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <span>
                      {importPreview.skippedAppBound} записей защищены новой схемой браузера и не читаются напрямую.
                      Перенесите их через экспорт в CSV.
                    </span>
                  </div>
                ) : null}

                <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[.07] bg-white/[.02]">
                  {(importPreview.items || []).map((it, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 border-b border-white/[.05] px-3 py-2 last:border-0"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-slate-200">{it.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {it.host || '—'}
                          {it.username ? ` · ${it.username}` : ' · без логина'}
                        </span>
                      </span>
                      {it.duplicate && (
                        <span className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          уже есть
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {!!importPreview.duplicates && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-vault-500"
                      checked={importSkipDup}
                      onChange={(e) => setImportSkipDup(e.target.checked)}
                    />
                    Пропустить дубликаты ({importPreview.duplicates})
                  </label>
                )}

                <p className="text-[11px] leading-relaxed text-slate-600">
                  Пароли расшифровываются на этом компьютере, не покидают его и сразу сохраняются в зашифрованном
                  виде. Предпросмотр показывает только имена и логины.
                </p>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-white/[.08] px-6 py-4">
                <Button variant="outline" className="flex-1" onClick={cancelImport} disabled={importCommitBusy}>
                  Отмена
                </Button>
                <Button className="flex-1" onClick={commitImport} disabled={importCommitBusy || importToCreate === 0}>
                  {importCommitBusy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                  {importCommitBusy ? 'Импортируем…' : `Импортировать ${importToCreate}`}
                </Button>
              </div>
            </>
          )}
        </Modal>

        {/* Мастер-пароль Firefox: профиль может быть защищён */}
        <Modal open={!!ffPwdFor} onClose={() => setFfPwdFor(null)} width="max-w-md">
          {ffPwdFor && (
            <>
              <ModalHeader
                title="Мастер-пароль Firefox"
                subtitle="Профиль защищён мастер-паролем — введите его, чтобы прочитать пароли"
                onClose={() => setFfPwdFor(null)}
              />
              <div className="space-y-3 px-6 py-4">
                <Field label="Мастер-пароль Firefox">
                  <input
                    autoFocus
                    type="password"
                    className="field"
                    value={ffPwd}
                    onChange={(e) => setFfPwd(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !ffPwdBusy) submitFfPassword()
                    }}
                  />
                </Field>
                {ffPwdErr && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    <AlertTriangle size={13} /> {ffPwdErr}
                  </div>
                )}
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Пароль используется только для расшифровки файла key4.db на этом компьютере и никуда не
                  передаётся.
                </p>
              </div>
              <div className="flex gap-2 border-t border-white/[.08] px-6 py-4">
                <Button variant="outline" className="flex-1" onClick={() => setFfPwdFor(null)} disabled={ffPwdBusy}>
                  Отмена
                </Button>
                <Button className="flex-1" onClick={submitFfPassword} disabled={ffPwdBusy}>
                  {ffPwdBusy ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                  {ffPwdBusy ? 'Проверяем…' : 'Продолжить'}
                </Button>
              </div>
            </>
          )}
        </Modal>

        {/* Хранилища: несколько независимых баз на одном ПК */}
        <Section
          icon={<Laptop size={17} />}
          title="Хранилища"
          desc="Несколько независимых хранилищ на одном ПК: у каждого свой мастер-пароль, своя база и своя локальная копия."
        >
          {prof && (
            <>
              <div className="space-y-2">
                {prof.profiles.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                      p.active ? 'border-[rgb(var(--ac500))]/40 bg-white/[.04]' : 'border-white/10'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      {profRename && profRename.id === p.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            autoFocus
                            className="field py-1.5 text-xs"
                            value={profRename.name}
                            onChange={(e) => setProfRename({ ...profRename, name: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveProfileRename()
                              if (e.key === 'Escape') setProfRename(null)
                            }}
                          />
                          <IconButton title="Сохранить" onClick={saveProfileRename} className="border border-white/10">
                            <Check size={14} />
                          </IconButton>
                          <IconButton title="Отмена" onClick={() => setProfRename(null)} className="border border-white/10">
                            <X size={14} />
                          </IconButton>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm text-slate-200">{p.name}</span>
                            {p.guest && (
                              <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                                чужой ПК
                              </span>
                            )}
                            {p.active && (
                              <span className="shrink-0 rounded bg-[rgb(var(--ac500))]/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[rgb(var(--ac300))]">
                                активно
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {p.lastUsedAt ? `последний вход: ${new Date(p.lastUsedAt).toLocaleString('ru-RU')}` : 'ещё не открывалось'}
                          </div>
                        </>
                      )}
                    </div>
                    {!p.active && !(profRename && profRename.id === p.id) && (
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1.5 text-xs"
                        onClick={() => doSwitchProfile(p.id)}
                        disabled={!!profBusy}
                      >
                        Открыть
                      </Button>
                    )}
                    <IconButton
                      title="Переименовать"
                      onClick={() => setProfRename({ id: p.id, name: p.name })}
                      disabled={!!profBusy}
                      className="border border-white/10"
                    >
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton
                      title="Удалить вместе с локальными данными"
                      onClick={() => doRemoveProfile(p)}
                      disabled={!!profBusy}
                      className="border border-white/10 text-slate-500 hover:text-rose-300"
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="text-xs" onClick={doCreateProfile} disabled={!!profBusy}>
                  {profBusy === 'create' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  Новое хранилище
                </Button>
                <Button variant="outline" className="text-xs" onClick={doWipeLocal} disabled={!!profBusy}>
                  {profBusy === 'wipe' ? <Loader2 size={14} className="animate-spin" /> : <Eraser size={14} />}
                  Стереть локальные данные
                </Button>
              </div>

              <Toggle
                checked={!!prof.guest}
                onChange={doGuest}
                label="Чужой ПК"
                desc="При выходе локальная база, настройки подключения и профиль удаляются. Записи в MySQL остаются нетронутыми."
              />

              <div className="rounded-xl border border-white/10 bg-white/[.03] px-3 py-2 text-[11px] leading-relaxed text-slate-500">
                Мастер-пароль хранится не в приложении, а в самой базе (соль + scrypt-верификатор).
                Поэтому разные хранилища на одном MySQL-сервере полностью независимы: у каждого своя соль, свой ключ и свои записи.
              </div>
            </>
          )}
        </Section>

        {/* О программе */}
        <Section icon={<Info size={17} />} title="О программе">
          <AboutButton onOpen={() => onOpenAbout?.()} version={appVersion} />
          <p className="text-center text-[11px] leading-relaxed text-slate-600">
            Sentry Vault · разработчик SKSoft · лицензия MIT
            <br />
            Шифрование scrypt (N=2¹⁵) + AES-256-GCM: в хранилище только шифротекст
          </p>
        </Section>
      </div>
    </motion.div>
  )
}
