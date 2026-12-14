import React from 'react'
import { motion } from 'framer-motion'
import { Minus, Square, Copy, Lock, LockOpen, Loader2 } from 'lucide-react'
import { sv } from '@/lib/sv'
import { Logo } from '@/components/ui'
import { useStore, useActions } from '@/store/store'

function WindowControls() {
  return (
    <div className="no-drag flex items-center">
      <button
        onClick={() => sv.win.minimize()}
        className="grid h-10 w-11 place-items-center text-slate-400 transition-colors hover:bg-white/[.07] hover:text-white"
      >
        <Minus size={15} />
      </button>
      <button
        onClick={() => sv.win.maximize()}
        className="grid h-10 w-11 place-items-center text-slate-400 transition-colors hover:bg-white/[.07] hover:text-white"
      >
        <Square size={12} />
      </button>
      <button
        onClick={() => sv.win.close()}
        className="grid h-10 w-12 place-items-center bg-transparent text-slate-400 transition-colors hover:bg-rose-500 hover:text-white"
      >
        <svg width="13" height="13" viewBox="0 0 13 13"><path d="M1 1L12 12M12 1L1 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
      </button>
    </div>
  )
}

export function TitleBar() {
  const { state } = useStore()
  const { lockNow } = useActions()
  const unlocked = state.phase === 'unlocked'

  // индикатор синхронизации в шапке: точка-статус + крутящийся значок при активной передаче
  const sync = state.sync
  const syncLabel =
    state.dbMode === 'mysql' ? 'MySQL'
    : state.dbMode === 'sqlite' ? 'SQLite'
    : state.dbMode === 'sync' ? 'Синхронизация'
    : state.dbMode ? 'Демо' : null
  const syncDot =
    sync?.mode === 'sync'
      ? sync.conflict ? 'bg-rose-400'
        : sync.mysqlUp ? 'bg-emerald-400'
        : 'bg-amber-400'
      : null
  const syncSpinner = sync?.mode === 'sync' && sync.syncing

  // кольцо обратного отсчёта до автоблокировки
  const total = state.settings.timeoutMin * 60
  const rem = state.lockCountdown ?? total
  const frac = total > 0 ? rem / total : 0
  const R = 9
  const C = 2 * Math.PI * R

  return (
    <header
      className="drag relative z-20 flex h-11 shrink-0 items-center justify-between border-b border-white/[.06] bg-gradient-to-b from-white/[.03] to-transparent px-3"
      onDoubleClick={() => sv.win.maximize()}
    >
      <div className="flex items-center gap-2.5 pl-1">
        <Logo size={22} />
        <span className="text-[13px] font-bold tracking-wide text-slate-200">
          Sentry<span className="text-vault-400">Vault</span>
        </span>
        {syncLabel && (
          <span className="ml-1 flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[.05] px-2 py-0.5 text-[10px] font-medium text-slate-400" title={sync?.lastError || undefined}>
            {syncSpinner && <Loader2 size={11} className="animate-spin text-vault-300" />}
            {syncLabel}
            {syncDot && <span className={`h-1.5 w-1.5 rounded-full ${syncDot}`} />}
          </span>
        )}
      </div>

      <div className="no-drag flex items-center gap-1">
        {unlocked && (
          <div className="mr-1 flex items-center gap-2">
            {state.settings.timeoutMin > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500" title="Автоблокировка">
                <svg width="22" height="22" viewBox="0 0 22 22" className="-rotate-90">
                  <circle cx="11" cy="11" r={R} fill="none" className="ring-track" strokeWidth="2" />
                  <circle
                    cx="11" cy="11" r={R} fill="none" strokeWidth="2" strokeLinecap="round"
                    style={{ stroke: 'rgb(var(--ac400))', transition: 'stroke-dashoffset 1s linear' }}
                    strokeDasharray={C}
                    strokeDashoffset={C * (1 - (frac || 0))}
                  />
                </svg>
                {Math.floor((rem || 0) / 60)}:{(rem || 0) % 60 < 10 ? '0' : ''}{(rem || 0) % 60}
              </div>
            )}
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={lockNow}
              title="Заблокировать (Ctrl+L)"
              className="rounded-lg border border-white/10 bg-white/[.06] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white"
            >
              <Lock size={13} className="inline -mt-0.5 mr-1" />
              Блокировать
            </motion.button>
          </div>
        )}
        {!unlocked && (
          <span className="mr-1 flex items-center gap-1.5 text-[11px] text-slate-500">
            <LockOpen size={13} /> Заблокировано
          </span>
        )}
        <WindowControls />
      </div>
    </header>
  )
}
