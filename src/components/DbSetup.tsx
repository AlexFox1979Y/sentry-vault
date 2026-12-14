import React, { useState } from 'react'
import { motion } from 'framer-motion'
import { Database, Server, KeyRound, HardDrive, RefreshCw, AlertTriangle, Loader2 } from 'lucide-react'
import { Button, Field, Logo, useAutoFocus } from '@/components/ui'
import { ProfilePicker } from '@/components/ProfilePicker'
import { useActions } from '@/store/store'
import type { DbConfig, StorageMode } from '@/lib/types'

const TABS: { value: StorageMode; icon: React.ReactNode; title: string; desc: string }[] = [
  { value: 'sqlite', icon: <HardDrive size={18} />, title: 'Локально', desc: 'файл SQLite на этом ПК' },
  { value: 'mysql', icon: <Server size={18} />, title: 'MySQL', desc: 'удалённая БД' },
  { value: 'sync', icon: <RefreshCw size={18} />, title: 'Синхронизация', desc: 'SQLite + MySQL' },
]

const SUBTITLE: Record<StorageMode, string> = {
  sqlite: 'Данные хранятся локально в шифрованном файле SQLite — без сети',
  mysql: 'Данные хранятся в MySQL и шифруются локально перед отправкой',
  sync: 'Офлайн-первый режим: локально + автосинхронизация с MySQL при соединении',
  demo: 'Демо-режим для проверки интерфейса',
}

export function DbSetup() {
  const { connectDb, bootError, state } = useActions()
  const [tab, setTab] = useState<StorageMode>('mysql')
  const [cfg, setCfg] = useState<DbConfig>({
    mode: 'mysql',
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: '',
    database: 'sentry_vault',
    ssl: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(bootError)
  const ref = useAutoFocus<HTMLInputElement>()

  async function submit(mode: StorageMode) {
    setBusy(true)
    setError(null)
    const r = await connectDb({ ...cfg, mode })
    if (!r.ok) setError(r.error || 'Не удалось подключиться')
    setBusy(false)
  }

  const needsMysql = tab === 'mysql' || tab === 'sync'

  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto p-6">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 200, damping: 24 }}
        className="glass-strong w-full max-w-lg rounded-3xl p-8 shadow-soft"
      >
        <div className="mb-6 flex items-center gap-3">
          <Logo size={44} animated />
          <div>
            <h1 className="text-xl font-extrabold text-slate-100">Подключение хранилища</h1>
            <p className="text-sm text-slate-500">{SUBTITLE[tab]}</p>
          </div>
        </div>

        {/* Если хранилищ несколько, здесь можно переключиться на готовое,
            не настраивая подключение заново. */}
        {state.profile && state.profile.profiles.length > 1 && (
          <div className="mb-5">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Хранилище
            </div>
            <ProfilePicker disabled={busy} />
          </div>
        )}

        {/* Переключатель источника */}
        <div className="mb-6 grid grid-cols-3 gap-2">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setTab(t.value)}
              className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 transition-all ${
                tab === t.value
                  ? 'border-vault-500/60 bg-vault-500/15 text-slate-100'
                  : 'border-white/10 bg-white/[.03] text-slate-400 hover:bg-white/[.06]'
              }`}
            >
              <span className={tab === t.value ? 'text-vault-300' : ''}>{t.icon}</span>
              <div className="text-center">
                <div className="text-[13px] font-semibold">{t.title}</div>
                <div className="text-[10px] opacity-70">{t.desc}</div>
              </div>
            </button>
          ))}
        </div>

        {!needsMysql ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-vault-500/20 bg-vault-500/10 p-4 text-sm text-slate-300">
              <KeyRound size={18} className="mt-0.5 shrink-0 text-vault-300" />
              <p>
                Локальное хранилище <b>SQLite</b> хранит данные <b>локально в зашифрованном виде</b>. Работает без
                сети. Позже в настройках можно включить синхронизацию с MySQL.
              </p>
            </div>
            <Button className="w-full" onClick={() => submit('sqlite')} disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <HardDrive size={16} />}
              {busy ? 'Создание…' : 'Использовать локально'}
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); submit(tab) }} className="space-y-4">
            {tab === 'sync' && (
              <div className="flex items-start gap-2.5 rounded-xl border border-vault-500/20 bg-vault-500/10 p-3 text-xs text-slate-300">
                <RefreshCw size={14} className="mt-0.5 shrink-0 text-vault-300" />
                <span>
                  В этом режиме всё работается офлайн в локальном SQLite, а при доступности MySQL данные переносятся
                  между устройствами автоматически.
                </span>
              </div>
            )}
            <Field label="Хост" required>
              <input ref={ref} className="field mono" value={cfg.host} onChange={(e) => setCfg({ ...cfg, host: e.target.value })} placeholder="db.example.com" />
            </Field>
            <div className="grid grid-cols-[110px_1fr] gap-3">
              <Field label="Порт">
                <input className="field mono" type="number" value={cfg.port} onChange={(e) => setCfg({ ...cfg, port: Number(e.target.value) })} />
              </Field>
              <Field label="База данных (database)" required>
                <input className="field mono" value={cfg.database} onChange={(e) => setCfg({ ...cfg, database: e.target.value })} placeholder="sentry_vault" />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Пользователь" required>
                <input className="field" value={cfg.user} onChange={(e) => setCfg({ ...cfg, user: e.target.value })} placeholder="root" />
              </Field>
              <Field label="Пароль">
                <input className="field" type="password" value={cfg.password} onChange={(e) => setCfg({ ...cfg, password: e.target.value })} placeholder="••••••••" />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-400">
              <input type="checkbox" className="h-4 w-4 accent-vault-500" checked={cfg.ssl} onChange={(e) => setCfg({ ...cfg, ssl: e.target.checked })} />
              Использовать SSL/TLS
            </label>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300"
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <div className="break-all">{error}</div>
              </motion.div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : tab === 'sync' ? <RefreshCw size={16} /> : <Database size={16} />}
              {busy ? 'Подключение…' : tab === 'sync' ? 'Включить синхронизацию' : 'Подключиться'}
            </Button>
          </form>
        )}
      </motion.div>
    </div>
  )
}