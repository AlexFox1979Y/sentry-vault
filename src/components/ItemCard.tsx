import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Copy, Check, Eye, EyeOff, ExternalLink, Globe, Pencil, MoreVertical,
  Star, Trash2, History as HistoryIcon, CopyCheck, ChevronDown, Users, Dna, Mail, KeyRound,
  Chrome, Compass, Flame, Monitor, Download,
} from 'lucide-react'
import { IconButton, Button, Chip } from '@/components/ui'
import { SkBrowserIcon } from '@/components/brand-icons'
import { useActions } from '@/store/store'
import { sv } from '@/lib/sv'
import type { VaultItem } from '@/lib/types'
import { avatarColor, initials, formatDateTime, hostFromUrl, timeAgo } from '@/lib/format'
import { totp } from '@/lib/totp'

/* ------------------------------------------------------------------ */
/* Кнопка копирования с фидбеком                                        */
/* ------------------------------------------------------------------ */
function CopyBtn({ text, label, size = 15 }: { text: string; label: string; size?: number }) {
  const { copyToClipboard } = useActions()
  const [done, setDone] = useState(false)
  if (!text) return null
  return (
    <IconButton
      title={`Копировать ${label.toLowerCase()}`}
      onClick={async () => {
        await copyToClipboard(text, label)
        setDone(true)
        setTimeout(() => setDone(false), 1400)
      }}
      className={`h-7 w-7 border border-white/10 ${done ? 'text-emerald-300' : ''}`}
    >
      {done ? <Check size={size} /> : <Copy size={size} />}
    </IconButton>
  )
}

/* ------------------------------------------------------------------ */
/* Пароль: маскировка + показ с авто-скрытием через 15с                 */
/* ------------------------------------------------------------------ */
function RevealPassword({
  value,
  label = 'Пароль',
  defaultHidden = true,
}: {
  value: string
  label?: string
  defaultHidden?: boolean
}) {
  const { state, copyToClipboard } = useActions()
  const hideByDefault = defaultHidden !== false ? state.settings.hidePasswordsByDefault : true
  const [visible, setVisible] = useState(false)
  const [until, setUntil] = useState(0)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (until > Date.now()) {
      const t = setTimeout(() => setTick((n) => n + 1), 1000)
      return () => clearTimeout(t)
    }
    if (visible && until <= Date.now() && until > 0) setVisible(false)
  }, [until, visible])

  const show = () => {
    setVisible(!visible)
    if (!visible) setUntil(Date.now() + 15000)
  }

  const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000))
  const R = 13
  const C = 2 * Math.PI * R
  const frac = until > 0 ? remaining / 15 : 0

  return (
    <div className="flex items-center gap-2">
      <div className="relative h-8 w-8 shrink-0">
        <button
          type="button"
          title={visible ? 'Скрыть' : 'Показать пароль'}
          onClick={show}
          className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-slate-400 transition-all duration-150 hover:bg-white/[.08] hover:text-slate-100 active:scale-95"
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        {visible && (
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            className="pointer-events-none absolute inset-0 -rotate-90"
          >
            <circle cx="16" cy="16" r={R} fill="none" className="ring-track" strokeWidth="2" />
            <circle
              cx="16" cy="16" r={R} fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - frac)}
              style={{ transition: 'stroke-dashoffset 1s linear' }}
            />
          </svg>
        )}
      </div>
      <span
        className={`mono flex-1 truncate text-sm ${visible ? 'selectable text-slate-100' : 'text-slate-500'}`}
        style={visible ? { letterSpacing: '0.12em' } : {}}
        onCopy={(e) => e.preventDefault()}
      >
        {visible ? value : '••••••••••••••••'}
        {visible && remaining > 0 && (
          <span className="ml-2 text-[10px] text-emerald-400 no-underline">скроется через {remaining}с</span>
        )}
      </span>
      <CopyBtn text={value} label={label} />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* TOTP-поле                                                           */
/* ------------------------------------------------------------------ */
function TotpField({ secret, label = 'Код подтверждения' }: { secret: string; label?: string }) {
  const { copyToClipboard } = useActions()
  const [res, setRes] = useState<{ code: string; remaining: number } | null>(null)

  useEffect(() => {
    let alive = true
    const run = async () => {
      try {
        const r = await totp(secret)
        if (alive) setRes({ code: r.code, remaining: r.remaining })
      } catch {
        /* невалидный секрет */
      }
    }
    run()
    const t = setInterval(run, 1000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [secret])

  const R = 11
  const C = 2 * Math.PI * R
  const frac = res ? res.remaining / 30 : 0

  return (
    <div className="flex items-center gap-3">
      <svg width="30" height="30" viewBox="0 0 30 30" className="-rotate-90 shrink-0">
        <circle cx="15" cy="15" r={R} fill="none" className="ring-track" strokeWidth="3" />
        <circle
          cx="15" cy="15" r={R} fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>
      <span className="mono selectable text-xl font-bold tracking-[0.2em] text-cyan-300">{res?.code ?? '······'}</span>
      <IconButton
        title="Копировать код"
        className="h-7 w-7 border border-white/10"
        onClick={() => copyToClipboard(res?.code || '', label)}
      >
        <Copy size={15} />
      </IconButton>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Строка поля                                                          */
/* ------------------------------------------------------------------ */
function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center min-h-[44px] gap-3 rounded-xl border border-white/[.06] bg-white/[.02] px-3.5 py-2.5">
      <div className="w-32 shrink-0 text-xs font-medium text-slate-500">{label}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Карточка                                                            */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* «Открыть сайт»: выбор браузера (Яндекс, Firefox и т.д.)              */
/* ------------------------------------------------------------------ */
// Прямой установщик Pipe Browser с сайта разработчика
const PIPE_DOWNLOAD_URL = 'https://pipetalk.ru/Pipe-Setup.exe'

const BROWSER_META: Record<string, { name: string; icon: React.ReactNode }> = {
  chrome: { name: 'Chrome', icon: <Chrome size={14} /> },
  edge: { name: 'Edge', icon: <Globe size={14} /> },
  yandex: { name: 'Яндекс', icon: <Compass size={14} /> },
  skbrowser: { name: 'Pipe Browser', icon: <SkBrowserIcon size={14} /> },
  firefox: { name: 'Firefox', icon: <Flame size={14} /> },
}

function OpenSiteButton({ url, password }: { url: string; password?: string }) {
  const { state, toast, saveAppSettings, copyToClipboard } = useActions()
  const [open, setOpen] = useState(false)
  const [installed, setInstalled] = useState<string[] | null>(null)
  const preferred = state.settings.openBrowser || 'default'

  useEffect(() => {
    sv.bridge
      .browsers()
      .then((list) => setInstalled(list.filter((b) => b.installed).map((b) => b.id)))
      .catch(() => setInstalled([]))
  }, [])

  const preferredName =
    preferred === 'default' ? 'браузере по умолчанию' : BROWSER_META[preferred]?.name || preferred

  async function openIn(id: string) {
    setOpen(false)
    // запоминаем выбор, чтобы следующее нажатие сразу открывало в нём
    if (id !== preferred) saveAppSettings({ openBrowser: id }).catch(() => {})
    const r = await sv.shell.openAndFill(url, id)
    if (!r.ok) {
      toast({ kind: 'error', title: 'Не удалось открыть сайт', desc: r.error || 'Проверьте адрес записи' }, 6000)
      return
    }
    if (r.builtin) {
      // Pipe Browser умеет автозаполнение сам, расширение ему не нужно —
      // пароль в буфер не копируем, браузер подставит его на странице
      toast(
        {
          kind: 'info',
          title: `Сайт открыт в ${r.browser}`,
          desc: 'Sentry Vault встроен в Pipe Browser: логин и пароль подставятся в форму входа автоматически.',
        },
        5200,
      )
    } else if (r.extensionSeen) {
      toast({ kind: 'info', title: `Сайт открыт в ${r.browser}`, desc: 'Логин и пароль подставятся в форму входа.' }, 4200)
    } else if (password) {
      // Расширения нет (например, временное дополнение Firefox исчезло после
      // перезапуска браузера) — не оставляем пользователя ни с чем: пароль
      // попадает в буфер, вставить его можно через Ctrl+V.
      await copyToClipboard(password, 'Пароль')
      toast(
        {
          kind: 'info',
          title: `Сайт открыт в ${r.browser}`,
          desc: 'Расширение не подключено — пароль скопирован в буфер, вставьте его через Ctrl+V. Подключить автозаполнение: Настройки → Автозаполнение в браузере.',
        },
        9000,
      )
    } else {
      toast(
        {
          kind: 'info',
          title: `Сайт открыт в ${r.browser}`,
          desc: 'Чтобы подставлять логин и пароль, установите расширение: Настройки → Автозаполнение в браузере.',
        },
        7000,
      )
    }
  }

  const available = (installed || []).filter((id) => BROWSER_META[id])

  return (
    <div className="relative">
      <div className="flex items-stretch overflow-hidden rounded-lg border border-white/10">
        <button
          type="button"
          title={`Открыть сайт и подставить логин/пароль в ${preferredName}`}
          onClick={() => openIn(preferred)}
          className="grid place-items-center px-2 text-slate-400 transition-colors hover:bg-white/[.08] hover:text-slate-100"
        >
          <ExternalLink size={15} />
        </button>
        <button
          type="button"
          title="Открыть с помощью…"
          onClick={() => setOpen((o) => !o)}
          className="grid place-items-center border-l border-white/10 px-1 text-slate-500 transition-colors hover:bg-white/[.08] hover:text-slate-200"
        >
          <ChevronDown size={13} />
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            className="glass-strong absolute right-0 top-10 z-30 w-52 overflow-hidden rounded-xl p-1 shadow-soft"
          >
            <div className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Открыть с помощью
            </div>
            {[
              { id: 'default', name: 'Браузер по умолчанию', icon: <Monitor size={14} /> },
              ...available.map((id) => ({ id, name: BROWSER_META[id].name, icon: BROWSER_META[id].icon })),
            ].map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => openIn(b.id)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-slate-300 transition-colors hover:bg-white/[.07] hover:text-white"
              >
                <span className="text-slate-400">{b.icon}</span>
                <span className="flex-1 truncate">{b.name}</span>
                {preferred === b.id && <Check size={13} className="shrink-0 text-vault-300" />}
              </button>
            ))}
            {installed && !available.includes('skbrowser') && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  sv.shell.open(PIPE_DOWNLOAD_URL)
                }}
                title="Скачать и установить Pipe Browser с pipetalk.ru"
                className="mt-1 flex w-full items-center gap-2.5 rounded-lg border-t border-white/[.06] px-3 py-2 text-left transition-colors hover:bg-white/[.07]"
              >
                <span className="text-slate-400">
                  <SkBrowserIcon size={14} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-slate-300">Pipe Browser</span>
                  <span className="block text-[10px] leading-tight text-slate-500">не установлен — скачать с pipetalk.ru</span>
                </span>
                <Download size={12} className="shrink-0 text-vault-300" />
              </button>
            )}
            {installed && available.length === 0 && (
              <div className="px-3 pb-2 pt-1 text-[11px] leading-snug text-slate-500">
                Браузеры не найдены — откроется браузер по умолчанию.
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function ItemCard({ onEdit }: { onEdit: (item: VaultItem) => void }) {
  const { state, set, select, toggleFavorite, trashItem, createItem, toast } = useActions()
  const item = state.detail
  const [, setTick] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])

  const [menuOpen, setMenuOpen] = useState(false)
  const [showNotes, setShowNotes] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [confirmTrash, setConfirmTrash] = useState(false)

  if (!item) return null

  const it = item
  const host = hostFromUrl(it.url)

  async function duplicate() {
    await createItem({
      name: `${it.name} (копия)`,
      username: it.username,
      password: it.password,
      url: it.url,
      email: it.email,
      apiKey: it.apiKey,
      notes: it.notes,
      totpSecret: it.totpSecret,
      customFields: it.customFields.map((f) => ({ ...f, id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` })),
      tags: it.tags,
      favorite: false,
    })
    setMenuOpen(false)
  }

  return (
    <motion.div
      key={item.id}
      initial={{ opacity: 0, x: 14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -14 }}
      transition={{ duration: 0.2 }}
      className="flex h-full min-w-0 flex-col overflow-y-auto"
    >
      {/* шапка */}
      <div className="flex items-start gap-4 border-b border-white/[.06] p-5 pb-4">
        <div
          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white shadow-lg"
          style={{ background: avatarColor(item.name) }}
        >
          {initials(item.name)}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 truncate text-lg font-bold text-slate-100">
            {item.name}
            {item.favorite && <Star size={15} className="shrink-0 fill-amber-400 text-amber-400" />}
          </h2>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
            {host ? <Globe size={12} /> : <Users size={12} />}
            <span className="truncate">{host || 'без сайта'}</span>
            <span className="opacity-40">·</span>
            <span>обновлено {timeAgo(item.updatedAt)}</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {item.url && <OpenSiteButton url={item.url} password={item.password} />}
          <Button variant="soft" className="px-3 py-2 text-xs" onClick={() => onEdit(item)}>
            <Pencil size={13} /> Изменить
          </Button>
          <div className="relative">
            <IconButton title="Ещё" className="border border-white/10" onClick={() => setMenuOpen(!menuOpen)}>
              <MoreVertical size={15} />
            </IconButton>
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  className="glass-strong absolute right-0 top-10 z-30 w-48 overflow-hidden rounded-xl p-1 shadow-soft"
                >
                  {[
                    { icon: CopyCheck, label: 'Дублировать', fn: duplicate },
                    { icon: HistoryIcon, label: 'История пароля', fn: () => { setShowHistory(!showHistory); setMenuOpen(false) } },
                    { icon: Star, label: item.favorite ? 'Убрать из избранного' : 'В избранное', fn: () => { toggleFavorite(item.id); setMenuOpen(false) } },
                    { icon: Trash2, label: 'В корзину', danger: true, fn: () => { setConfirmTrash(true); setMenuOpen(false) } },
                  ].map((a) => (
                    <button
                      key={a.label}
                      onClick={a.fn}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                        a.danger ? 'text-rose-300 hover:bg-rose-500/10' : 'text-slate-300 hover:bg-white/[.07] hover:text-white'
                      }`}
                    >
                      <a.icon size={15} /> {a.label}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* поля */}
      <div className="flex-1 space-y-2 p-5 pb-8">
        <FieldRow label="Логин">
          <div className="flex items-center gap-2">
            <span className="selectable flex-1 truncate text-sm text-slate-200">{item.username || '—'}</span>
            <CopyBtn text={item.username} label="Логин" />
          </div>
        </FieldRow>

        {item.email && (
          <FieldRow label="Email">
            <div className="flex items-center gap-2">
              <Mail size={14} className="shrink-0 text-slate-500" />
              <span className="selectable flex-1 truncate text-sm text-slate-200">{item.email}</span>
              <CopyBtn text={item.email} label="Email" />
            </div>
          </FieldRow>
        )}

        <FieldRow label="Пароль">
          <RevealPassword value={item.password} label="Пароль" />
        </FieldRow>

        {item.apiKey && (
          <FieldRow label="API-ключ">
            <div className="flex items-center gap-2">
              <KeyRound size={14} className="shrink-0 text-slate-500" />
              <RevealPassword value={item.apiKey} label="API-ключ" />
            </div>
          </FieldRow>
        )}

        {item.url && (
          <FieldRow label="Сайт">
            <div className="flex items-center gap-2">
              <span className="selectable mono flex-1 truncate text-[13px] text-vault-300">{host}</span>
              <CopyBtn text={host} label="URL" />
            </div>
          </FieldRow>
        )}

        {item.totpSecret && (
          <FieldRow label="2FA">
            <TotpField secret={item.totpSecret} />
          </FieldRow>
        )}

        {item.customFields.map((f) => (
          <FieldRow key={f.id} label={f.label || 'Поле'}>
            {f.type === 'otp' && /^[A-Za-z2-7]+=*$/.test(f.value) ? (
              <TotpField secret={f.value} label={f.label || 'Код'} />
            ) : f.type === 'password' ? (
              <RevealPassword value={f.value} label={f.label || 'Поле'} />
            ) : (
              <div className="flex items-center gap-2">
                <span className="selectable flex-1 truncate text-sm text-slate-200">{f.value || '—'}</span>
                <CopyBtn text={f.value} label={f.label || 'Значение'} />
              </div>
            )}
          </FieldRow>
        ))}

        {item.notes && (
          <button
            onClick={() => setShowNotes(!showNotes)}
            className="flex w-full items-center justify-between rounded-xl border border-white/[.06] bg-white/[.02] px-3.5 py-2.5 text-xs font-medium text-slate-400 hover:bg-white/[.05]"
          >
            <span>Заметки</span>
            <ChevronDown size={14} className={`transition-transform ${showNotes ? 'rotate-180' : ''}`} />
          </button>
        )}
        <AnimatePresence>
          {showNotes && item.notes && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <pre className="selectable whitespace-pre-wrap rounded-xl border border-white/[.06] bg-white/[.02] p-3.5 text-[13px] leading-relaxed text-slate-300">
                {item.notes}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>

        {item.tags.length > 0 && (
          <div className="pt-1.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Dna size={13} /> Теги
            </div>
            <div className="flex flex-wrap gap-1.5">
              {item.tags.map((t) => (
                <Chip key={t} onClick={() => { set({ tagFilter: t }); select(item.id) }}>{t}</Chip>
              ))}
            </div>
          </div>
        )}

        {/* история пароля */}
        {item.passwordHistory.length > 0 && (
          <div className="pt-3">
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              <HistoryIcon size={14} /> История пароля ({item.passwordHistory.length})
              <ChevronDown size={13} className={`transition-transform ${showHistory ? 'rotate-180' : ''}`} />
            </button>
            <AnimatePresence>
              {showHistory && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mt-2 space-y-1.5">
                    {item.passwordHistory.map((h, idx) => (
                      <motion.div
                        key={`${h.at}-${idx}`}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex items-center gap-2 rounded-lg border border-white/[.05] bg-white/[.02] px-3 py-2"
                      >
                        <HistoryIcon size={12} className="shrink-0 text-slate-600" />
                        <span className="mono selectable flex-1 truncate text-[13px] text-slate-400">{h.password}</span>
                        <span className="shrink-0 text-[11px] text-slate-600">{formatDateTime(h.at)}</span>
                        <CopyBtn text={h.password} label="Пароль из истории" size={13} />
                      </motion.div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* подтверждение удаления */}
      <AnimatePresence>
        {confirmTrash && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4"
            onClick={() => setConfirmTrash(false)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 14 }}
              animate={{ scale: 1, y: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong w-full max-w-sm rounded-2xl p-6 shadow-soft"
            >
              <div className="mb-3 text-lg font-bold text-slate-100">Удалить запись?</div>
              <p className="text-sm text-slate-400">
                «{item.name}» будет перемещена в корзину. Оттуда её можно восстановить.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirmTrash(false)}>Отмена</Button>
                <Button
                  variant="danger"
                  onClick={async () => {
                    await trashItem(item.id)
                    setConfirmTrash(false)
                  }}
                >
                  Удалить
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
