import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ShieldCheck, Check, AlertTriangle, Info, X, Trash2, Lock } from 'lucide-react'
import { Logo, usePrefersReducedMotion } from '@/components/ui'
import { StoreProvider, useActions, useStore } from '@/store/store'
import { DialogProvider } from '@/components/Dialog'
import { sv } from '@/lib/sv'
import { TitleBar } from '@/components/TitleBar'
import { Splash } from '@/components/Splash'
import { DbSetup } from '@/components/DbSetup'
import { FirstRun } from '@/components/FirstRun'
import { Locked } from '@/components/Locked'
import { VaultScreen } from '@/components/VaultScreen'
import { SettingsView } from '@/components/SettingsView'
import { TrashView } from '@/components/TrashView'
import { SyncBanner } from '@/components/SyncBanner'
import { AboutDialog } from '@/components/AboutDialog'

/* ------------------------------------------------------------------ */
/* Фон-подложка: шары хаотично блуждают по всему окну                   */
/* ------------------------------------------------------------------ */
// Траектория — случайные точки в долях рабочей области, замкнутые в
// кольцо (последняя совпадает с первой), поэтому шар движется бесконечно
// и без рывка на стыке. Интервалы между точками тоже случайные, из-за
// чего скорость «гуляет» и движение не выглядит механическим.
type Waypoint = { x: number; y: number; s: number }
type Path = { points: Waypoint[]; times: number[] }

function makePath(count = 7): Path {
  const points: Waypoint[] = []
  for (let i = 0; i < count; i++) {
    points.push({
      // немного выходим за края: шар уходит за границу и возвращается
      x: -0.1 + Math.random() * 1.2,
      y: -0.1 + Math.random() * 1.2,
      s: 0.8 + Math.random() * 0.55,
    })
  }
  points.push(points[0])

  const gaps = points.slice(1).map(() => 0.6 + Math.random() * 1.2)
  const total = gaps.reduce((a, b) => a + b, 0)
  const times = [0]
  let acc = 0
  for (const g of gaps) {
    acc += g / total
    times.push(acc)
  }
  times[times.length - 1] = 1
  return { points, times }
}

// Размер окна: точки траектории считаются в пикселях от него, чтобы
// «рабочее пространство» было действительно всё окно, а не фиксированные
// 30 пикселей вокруг исходной позиции.
function useViewport() {
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return vp
}

function Orb({
  size,
  background,
  path,
  duration,
  vp,
  reduce,
  still,
}: {
  size: number
  background: string
  path: Path
  duration: number
  vp: { w: number; h: number }
  reduce: boolean
  /** неподвижная позиция для режима «уменьшить движение» */
  still: { left: string; top: string }
}) {
  // при «уменьшить движение» шары просто стоят на своих местах
  if (reduce) {
    return (
      <div
        className="orb"
        style={{ width: size, height: size, left: still.left, top: still.top, background }}
      />
    )
  }

  const maxX = Math.max(1, vp.w - size)
  const maxY = Math.max(1, vp.h - size)

  return (
    <motion.div
      className="orb"
      style={{ width: size, height: size, background }}
      initial={false}
      animate={{
        x: path.points.map((p) => Math.round(p.x * maxX)),
        y: path.points.map((p) => Math.round(p.y * maxY)),
        scale: path.points.map((p) => p.s),
      }}
      transition={{
        duration,
        times: path.times,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    />
  )
}

function BackgroundOrbs() {
  const reduce = usePrefersReducedMotion()
  const vp = useViewport()
  // Траектории генерируются один раз за сессию: при ресайзе меняются
  // только пиксельные координаты, сам маршрут остаётся прежним.
  const paths = useMemo(() => [makePath(), makePath(), makePath()], [])

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <Orb
        size={288}
        vp={vp}
        reduce={reduce}
        path={paths[0]}
        duration={37}
        still={{ left: '6%', top: '-4%' }}
        background="radial-gradient(circle, rgb(var(--ac-to2) / 0.32) 0%, rgb(var(--ac-to2) / 0) 70%)"
      />
      <Orb
        size={320}
        vp={vp}
        reduce={reduce}
        path={paths[1]}
        duration={29}
        still={{ left: '62%', top: '18%' }}
        background="radial-gradient(circle, rgb(var(--ac500) / 0.28) 0%, rgb(var(--ac500) / 0) 70%)"
      />
      <Orb
        size={384}
        vp={vp}
        reduce={reduce}
        path={paths[2]}
        duration={46}
        still={{ left: '24%', top: '58%' }}
        background="radial-gradient(circle, rgb(var(--ac-to) / 0.18) 0%, rgb(var(--ac-to) / 0) 70%)"
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Тост-стойка                                                          */
/* ------------------------------------------------------------------ */
function ToastHost() {
  const { state, set, dismissToast, clearClipboardNow } = useActions()
  const copy = state.copyInfo

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex flex-col-reverse items-end gap-2.5">
      <AnimatePresence>
        {copy && state.toasts.some((t) => t.kind === 'copy') && (
          <motion.div
            key={`copy-${copy.key}`}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            className="glass-strong pointer-events-auto flex w-72 items-center gap-3 rounded-2xl px-4 py-3 shadow-soft"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-vault-500/20 text-vault-300">
              <Trash2 size={15} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-slate-100">{copy.label} — в буфере</div>
              <div className="text-[11px] text-slate-400">очистится автоматически</div>
            </div>
            <button onClick={clearClipboardNow} className="shrink-0 rounded-lg bg-white/[.06] px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/10">
              Очистить
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {state.toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={`glass-strong pointer-events-auto flex w-72 items-start gap-3 rounded-2xl px-4 py-3 shadow-soft ${
              t.kind === 'error' ? 'border-rose-500/30' : ''
            }`}
          >
            <span
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                t.kind === 'success' ? 'bg-emerald-500/20 text-emerald-300'
                : t.kind === 'error' ? 'bg-rose-500/20 text-rose-300'
                : 'bg-white/10 text-slate-300'
              }`}
            >
              {t.kind === 'success' ? <Check size={15} /> : t.kind === 'error' ? <AlertTriangle size={15} /> : t.kind === 'copy' ? <Lock size={14} /> : <Info size={15} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold leading-snug text-slate-100">{t.title}</div>
              {t.desc && <div className="text-[11px] leading-snug text-slate-400">{t.desc}</div>}
            </div>
            <button onClick={() => dismissToast(t.id)} className="shrink-0 text-slate-500 hover:text-white">
              <X size={13} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Скелет приложения                                                    */
/* ------------------------------------------------------------------ */
function AppShell() {
  const { state, set, boot, lockNow, refresh } = useActions()
  const openedNewRef = useRef(false)
  const lastSyncRef = useRef<any>(null)
  const unlockedRef = useRef(state.phase)
  unlockedRef.current = state.phase

  // «О программе» открывается и из настроек, и из меню трея, поэтому живёт
  // на уровне приложения — диалог доступен даже когда хранилище заблокировано.
  const [aboutOpen, setAboutOpen] = useState(false)

  // инициализация
  useEffect(() => {
    if (!openedNewRef.current) {
      openedNewRef.current = true
      boot()
    }
  }, [])

  // подписка на события main-процесса
  useEffect(() => {
    const offs = [
      sv.events.onLock(() => {
        set({ phase: 'locked', items: [], detail: null, selectedId: null, toasts: [], copyInfo: null, screen: 'vault' })
      }),
      sv.events.onUnlock(() => boot()),
      sv.events.onDbChanged(() => boot()),
      // сменили локальное хранилище или стёрли его данные
      sv.events.onProfileChanged(() => boot()),
      sv.events.onSync((s) => {
        const prev = lastSyncRef.current
        set({ sync: s })
        lastSyncRef.current = s
        // синхронизация только что завершилась — обновляем список, если разблокировано
        if (s && prev && !s.syncing && prev.syncing && unlockedRef.current === 'unlocked') {
          refresh()
        }
      }),
      // «О программе» из меню трея
      sv.events.onAbout(() => setAboutOpen(true)),
      // переход в раздел из трея («Настройки»)
      sv.events.onNavigate((screen) => {
        if (screen === 'settings' || screen === 'vault' || screen === 'trash') {
          set({ screen })
        }
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  // глобальные хоткеи
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state.phase !== 'unlocked') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        lockNow()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('sv:new-record'))
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        document.getElementById('vault-search')?.focus()
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === ',' )) {
        e.preventDefault()
        set({ screen: state.screen === 'settings' ? 'vault' : 'settings' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.phase, state.screen])

  // при разблокировке по событию (если пришло извне)
  return (
    <div className="app-bg relative flex h-full flex-col overflow-hidden text-slate-100">
      <BackgroundOrbs />
      <TitleBar />
      <div className="relative z-10 min-h-0 flex-1">
        {/* Простое условное рендерирование фаз — БЕЗ AnimatePresence/mode="wait":
            вложенные exit-анимации могли зависать и не давать смонтироваться
            новому экрану (пустой контент при живом тайтлбаре). */}
        {state.phase === 'boot' && <Splash />}
        {state.phase === 'dbSetup' && <DbSetup />}
        {state.phase === 'firstRun' && <FirstRun />}
        {state.phase === 'locked' && <Locked />}
        {state.phase === 'unlocked' && (
          <div className="h-full">
            {state.screen === 'trash' && <TrashView onClose={() => set({ screen: 'vault' })} onOpenSettings={() => set({ screen: 'settings' })} />}
            {state.screen === 'settings' && (
              <SettingsView onClose={() => set({ screen: 'vault' })} onOpenAbout={() => setAboutOpen(true)} />
            )}
            {state.screen === 'vault' && <VaultScreen onOpenSettings={() => set({ screen: 'settings' })} />}
          </div>
        )}
      </div>
      <ToastHost />
      <SyncBanner />
      {/* «О программе» доступно в любой фазе, в том числе на экране блокировки */}
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  )
}

/* навигация остаётся внутри экранов */
export default function App() {
  return (
    <StoreProvider>
      <DialogProvider>
        <AppShell />
      </DialogProvider>
    </StoreProvider>
  )
}
