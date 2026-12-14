import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { RefreshCw, CloudOff, Loader2, AlertTriangle } from 'lucide-react'
import { useActions } from '@/store/store'

/* ------------------------------------------------------------------ */
/* Плашка состояния синхронизации                                       */
/*   • идёт синхронизация — всплывающая плашка со спиннером;            */
/*     показывается ТОЛЬКО когда есть реальные изменения для передачи   */
/*     (pendingChanges) и синхронизация длится дольше 600 мс —          */
/*     фоновые проверки связи плашку не поднимают;                      */
/*   • нет соединения с MySQL (режим sync) — плашка «офлайн»;           */
/*   • конфликт мастер-паролей — красная плашка.                        */
/* ------------------------------------------------------------------ */
export function SyncBanner() {
  const { state, syncNow } = useActions()
  const s = state.sync
  const isSync = s.mode === 'sync'
  // реальная передача данных = спиннер + есть что отправлять.
  // Фоновые heartbeat-проверки (pendingChanges=false) плашку не показывают.
  const syncingRaw = isSync && s.syncing && !!s.pendingChanges
  const conflicting = isSync && s.conflict && !s.syncing
  const offline = isSync && !s.mysqlUp && !s.syncing && !s.conflict
  // задержка показа: не мигаем, если синхронизация завершилась быстро
  const [showSyncing, setShowSyncing] = useState(false)
  useEffect(() => {
    if (!syncingRaw) {
      setShowSyncing(false)
      return
    }
    const t = setTimeout(() => setShowSyncing(true), 600)
    return () => clearTimeout(t)
  }, [syncingRaw])

  if (!isSync) return null

  return (
    <div className="pointer-events-none fixed right-4 top-14 z-[90] flex flex-col items-end gap-2">
      <AnimatePresence>
        {showSyncing && (
          <motion.div
            key="syncing"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="glass-strong pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-vault-500/30 px-4 py-2.5 shadow-soft"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-vault-500/20 text-vault-300">
              <Loader2 size={15} className="animate-spin" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-slate-100">Идёт синхронизация с базой…</div>
              <div className="text-[11px] text-slate-400">
                {s.lastSyncAt ? `последняя: ${new Date(s.lastSyncAt).toLocaleTimeString('ru')}` : 'изменения переносятся между устройствами'}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {conflicting && (
          <motion.div
            key="conflict"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="glass-strong pointer-events-auto flex max-w-xs items-center gap-2.5 rounded-2xl border border-rose-500/30 px-4 py-2.5 shadow-soft"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-rose-500/20 text-rose-300">
              <AlertTriangle size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-slate-100">Конфликт мастер-паролей</div>
              <div className="text-[11px] leading-snug text-slate-400">{s.lastError || 'Данные не синхронизируются'}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {offline && (
          <motion.div
            key="offline"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="glass-strong pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-amber-500/30 px-4 py-2.5 shadow-soft"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-500/20 text-amber-300">
              <CloudOff size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-slate-100">Нет соединения с базой</div>
              <div className="text-[11px] text-slate-400">данные сохраняются локально — синхронизация при подключении</div>
            </div>
            <button
              onClick={() => syncNow()}
              className="pointer-events-auto ml-1 flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
            >
              <RefreshCw size={12} /> Повторить
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
