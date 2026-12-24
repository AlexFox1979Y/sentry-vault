import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ShieldCheck,
  Database,
  KeyRound,
  Globe,
  Monitor,
  RefreshCw,
  Loader2,
  Download,
  Check,
  AlertTriangle,
  ExternalLink,
  Github,
  Scale,
  Cpu,
} from 'lucide-react'
import { Button, Logo, Modal, ModalHeader } from '@/components/ui'
import { sv } from '@/lib/sv'
import type { AppInfo, UpdateState } from '@/lib/types'

// Константы продукта. Версию подставляет main-процесс (app.getVersion()),
// чтобы в диалоге не расходились данные о сборке.
const DEVELOPER = 'SKSoft'
const REPO_URL = 'https://github.com/AlexFox1979Y/sentry-vault'
const LICENSE_URL = REPO_URL + '/blob/main/LICENSE'

// Группы возможностей для «О программе». Держим текстом, а не данными из кода:
// это описание продукта, его нужно редактировать осознанно.
const FEATURES: {
  icon: React.ElementType
  title: string
  desc: string
  items: string[]
}[] = [
  {
    icon: ShieldCheck,
    title: 'Безопасность',
    desc: 'Пароли не покидают компьютер',
    items: [
      'Шифрование AES-256-GCM, ключ выводится из мастер-пароля (scrypt)',
      'В файле и базе — только шифротекст, ключ живёт лишь в памяти',
      'Автоблокировка по таймауту, при сворачивании и блокировке Windows',
      'Буфер обмена очищается автоматически',
    ],
  },
  {
    icon: Database,
    title: 'Хранение',
    desc: 'Локально или на своём сервере',
    items: [
      'SQLite — один файл на компьютере, без сети',
      'MySQL — общая база для нескольких устройств',
      'Гибридный режим: работа офлайн с автоматической синхронизацией',
      'Корзина с восстановлением и история смены паролей',
    ],
  },
  {
    icon: KeyRound,
    title: 'Работа с записями',
    desc: 'Поиск и порядок в сотнях паролей',
    items: [
      'Теги, избранное, поиск и сортировка',
      'Генератор паролей с оценкой энтропии',
      'Коды двухфакторной аутентификации (TOTP) в карточке',
      'Импорт из Firefox и CSV-файлов — с тегом источника',
    ],
  },
  {
    icon: Globe,
    title: 'Автозаполнение',
    desc: 'Chrome, Edge, Яндекс, Firefox, Pipe Browser',
    items: [
      'Расширение подставляет логин и пароль на странице входа',
      'Pipe Browser работает без расширения: автозаполнение и коды 2FA встроены в браузер',
      'Локальный мост 127.0.0.1 — данные не уходят в интернет',
      'Кнопка «Открыть сайт»: страница открывается сразу с заполненной формой',
      'Сохранение новых паролей из браузера в хранилище',
    ],
  },
  {
    icon: Monitor,
    title: 'Приложение',
    desc: 'Windows, без фоновых сюрпризов',
    items: [
      'Значок в трее: окно сворачивается туда, автозаполнение продолжает работать',
      'Меню трея и все подтверждения — в стиле приложения и в цвет выбранного акцента',
      'Несколько локальных хранилищ на одном ПК и режим «Чужой ПК»',
      'Автообновление из GitHub Releases',
      'Три темы и семь акцентных цветов',
      'Открытый исходный код под лицензией MIT',
    ],
  },
]

function StatusRow({
  icon,
  text,
  tone = 'muted',
}: {
  icon: React.ReactNode
  text: string
  tone?: 'muted' | 'ok' | 'warn' | 'err'
}) {
  const color =
    tone === 'ok'
      ? 'text-emerald-300'
      : tone === 'warn'
        ? 'text-amber-300'
        : tone === 'err'
          ? 'text-rose-300'
          : 'text-slate-400'
  return (
    <div className={`flex items-center gap-2 text-[11px] ${color}`}>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 leading-snug">{text}</span>
    </div>
  )
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [upd, setUpd] = useState<UpdateState | null>(null)
  const [busy, setBusy] = useState(false)

  // начальное состояние обновлений + подписка на прогресс
  useEffect(() => {
    if (!open) return
    let alive = true
    sv.about
      .info()
      .then((i) => alive && setInfo(i))
      .catch(() => {})
    sv.update
      .state()
      .then((s) => alive && setUpd(s))
      .catch(() => {})
    const off = sv.events.onUpdate((s) => {
      if (alive) setUpd(s)
    })
    return () => {
      alive = false
      off()
    }
  }, [open])

  async function checkUpdates() {
    setBusy(true)
    try {
      const s = await sv.update.check()
      setUpd(s)
    } catch (e) {
      setUpd({
        status: 'error',
        currentVersion: info?.version || '',
        version: null,
        percent: 0,
        error: String((e as Error)?.message || e),
        releaseNotes: null,
      })
    } finally {
      setBusy(false)
    }
  }

  async function installUpdate() {
    await sv.update.install()
  }

  const version = info?.version || upd?.currentVersion || '—'
  const status = upd?.status || 'idle'

  return (
    <Modal open={open} onClose={onClose} width="max-w-2xl">
      <ModalHeader
        title="О программе"
        subtitle="Менеджер паролей для Windows с автозаполнением в браузере"
        onClose={onClose}
      />

      <div className="max-h-[calc(100vh-16rem)] space-y-4 overflow-y-auto px-6 py-5">
        {/* шапка: логотип, название, версия, разработчик */}
        <div className="flex items-center gap-3.5">
          <Logo size={48} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-slate-100">Sentry Vault</h3>
              <span className="mono rounded-md border border-white/10 bg-white/[.05] px-1.5 py-0.5 text-[11px] font-semibold text-slate-300">
                v{version}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Разработчик: <span className="font-semibold text-slate-300">{DEVELOPER}</span>
            </p>
          </div>
        </div>

        <p className="text-[12px] leading-relaxed text-slate-400">
          Sentry Vault хранит пароли, логины и коды двухфакторной аутентификации в зашифрованном виде и подставляет
          их на страницах входа. Всё шифрование выполняется на вашем компьютере: ни мастер-пароль, ни сохранённые
          данные не передаются наружу.
        </p>

        {/* возможности */}
        <div className="space-y-2.5">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-white/[.07] bg-white/[.025] p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-vault-500/15 text-vault-300">
                  <f.icon size={14} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight text-slate-200">{f.title}</span>
                  <span className="block text-[10.5px] leading-tight text-slate-500">{f.desc}</span>
                </span>
              </div>
              <ul className="space-y-1 pl-9">
                {f.items.map((it) => (
                  <li key={it} className="flex gap-1.5 text-[11.5px] leading-snug text-slate-400">
                    <Check size={11} className="mt-[3px] shrink-0 text-vault-400/80" />
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* обновления */}
        <div className="rounded-xl border border-white/[.07] bg-white/[.03] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-semibold text-slate-200">
              <RefreshCw size={13} className="text-vault-300" /> Обновления
            </span>
            <span className="mono text-[11px] text-slate-500">текущая v{version}</span>
          </div>

          {status === 'checking' && (
            <StatusRow icon={<Loader2 size={12} className="animate-spin" />} text="Проверяем наличие новой версии…" />
          )}
          {status === 'downloading' && (
            <div className="space-y-1.5">
              <StatusRow
                icon={<Download size={12} />}
                text={`Скачиваем обновление ${upd?.version ? 'v' + upd.version : ''} — ${upd?.percent ?? 0}%`}
              />
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[.07]">
                <motion.div
                  className="h-full rounded-full bg-vault-500"
                  initial={false}
                  animate={{ width: `${upd?.percent ?? 0}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>
          )}
          {status === 'available' && (
            <StatusRow
              icon={<Download size={12} />}
              text={`Доступна версия ${upd?.version ? 'v' + upd.version : ''}, скачиваем в фоне…`}
              tone="warn"
            />
          )}
          {status === 'ready' && (
            <StatusRow
              icon={<Check size={12} />}
              text={`Версия ${upd?.version ? 'v' + upd.version : ''} скачана — можно установить и перезапустить`}
              tone="ok"
            />
          )}
          {status === 'none' && (
            <StatusRow icon={<Check size={12} />} text="Установлена последняя версия" tone="ok" />
          )}
          {status === 'error' && (
            <StatusRow icon={<AlertTriangle size={12} />} text={upd?.error || 'Не удалось проверить обновления'} tone="err" />
          )}
          {status === 'unsupported' && (
            <StatusRow
              icon={<AlertTriangle size={12} />}
              text={upd?.error || 'Обновления работают только в установленной версии'}
              tone="warn"
            />
          )}
          {status === 'idle' && (
            <StatusRow icon={<RefreshCw size={12} />} text="Проверка выполняется автоматически при запуске" />
          )}

          <div className="mt-2.5 flex gap-2">
            <Button
              variant="outline"
              className="flex-1 py-2 text-[12px]"
              onClick={checkUpdates}
              disabled={busy || status === 'checking' || status === 'downloading'}
            >
              {busy || status === 'checking' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              Проверить обновления
            </Button>
            {status === 'ready' && (
              <Button className="flex-1 py-2 text-[12px]" onClick={installUpdate}>
                <Download size={13} /> Установить и перезапустить
              </Button>
            )}
          </div>
        </div>

        {/* лицензия и ссылки */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[.07] pt-3">
          <div className="text-[11px] leading-snug text-slate-500">
            © 2026 {DEVELOPER} · Лицензия MIT
            {info && (
              <span className="mono ml-2 text-[10px] text-slate-600">
                Electron {info.electron} · {info.arch}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => sv.shell.open(REPO_URL)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[.06] hover:text-white"
            >
              <Github size={12} /> GitHub
            </button>
            <button
              onClick={() => sv.shell.open(LICENSE_URL)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[.06] hover:text-white"
            >
              <Scale size={12} /> MIT
            </button>
            <button
              onClick={() => sv.shell.open(REPO_URL + '/releases')}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[.06] hover:text-white"
            >
              <ExternalLink size={12} /> Релизы
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// Кнопка-строка для секции настроек: открывает диалог и показывает версию
export function AboutButton({ onOpen, version }: { onOpen: () => void; version?: string }) {
  return (
    <button
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.03] p-3 text-left transition-colors hover:bg-white/[.06]"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-vault-500/15 text-vault-300">
        <Cpu size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-slate-200">Возможности и обновления</span>
        <span className="block text-[11px] text-slate-500">
          Разработчик {DEVELOPER}, лицензия MIT{version ? ` · v${version}` : ''}
        </span>
      </span>
      <ExternalLink size={14} className="shrink-0 text-slate-500" />
    </button>
  )
}
