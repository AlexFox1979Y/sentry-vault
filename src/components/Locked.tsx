import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Eye, EyeOff, KeyRound, Loader2, Timer, ShieldAlert } from 'lucide-react'
import { Button, LogoHero, useAutoFocus } from '@/components/ui'
import { useActions } from '@/store/store'

export function Locked() {
  const { unlock, dbMode } = useActions()
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shake, setShake] = useState(0)
  const [wait, setWait] = useState(0) // секунды блокировки после неудач
  const [caps, setCaps] = useState(false)
  const [leftAttempts, setLeftAttempts] = useState<number | null>(null)
  const ref = useAutoFocus<HTMLInputElement>()

  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    setCaps(false)
  }, [pw])

  useEffect(() => {
    if (wait > 0 && !countdownRef.current) {
      countdownRef.current = setInterval(() => setWait((w) => (w > 1 ? w - 1 : 0)), 1000)
    }
    if (wait === 0 && countdownRef.current) {
      clearInterval(countdownRef.current)
      countdownRef.current = null
    }
    return () => {}
  }, [wait])

  async function submit() {
    if (busy || wait > 0) return
    if (!pw) {
      setError('Введите мастер-пароль')
      setShake((s) => s + 1)
      return
    }
    setBusy(true)
    setError(null)
    const r = await unlock(pw)
    setBusy(false)
    if (!r.ok) {
      setShake((s) => s + 1)
      if (r.lockedOut) {
        setWait(r.wait || 60)
        setError('Слишком много попыток. Попробуйте позже.')
      } else if (r.firstRun) {
        setError('Хранилище ещё не создано')
      } else {
        setError(r.message || 'Неверный мастер-пароль')
        if (r.left != null) setLeftAttempts(r.left)
      }
      setPw('')
    }
  }

  const attemptsNote = useMemo(() => (leftAttempts != null ? `Осталось попыток: ${leftAttempts}` : null), [leftAttempts])

  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24 }}
        className="w-full max-w-sm"
      >
        <div className="mb-5 flex flex-col items-center text-center">
          <motion.div animate={shake ? { rotate: [0, -6, 6, -4, 4, 0] } : {}} key={shake}>
            <LogoHero size={84} />
          </motion.div>
          <h1 className="-mt-2 text-2xl font-extrabold tracking-tight text-slate-100">
            Sentry<span className="text-gradient">Vault</span>
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Хранилище заблокировано — введите мастер-пароль
            {dbMode === 'demo' && <span className="ml-1 rounded bg-white/[.06] px-1.5 py-0.5 text-[10px] uppercase">демо</span>}
          </p>
        </div>

        <div className={`glass-strong rounded-3xl p-6 shadow-soft ${shake ? 'animate-shake' : ''}`} key={`box-${shake}`}>
          <label className="block">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">Мастер-пароль</span>
            <div className="relative">
              <KeyRound size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                ref={ref}
                type={show ? 'text' : 'password'}
                className={`field py-3.5 pl-10 pr-12 text-base mono ${error ? 'field-error' : ''}`}
                value={pw}
                placeholder="••••••••••••"
                disabled={busy || wait > 0}
                onChange={(e) => { setPw(e.target.value); setError(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
                onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))}
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          {caps && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
              <ShieldAlert size={13} /> Включён Caps Lock
            </motion.div>
          )}

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="mt-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {error}
                  {attemptsNote && <span className="ml-1 opacity-80">({attemptsNote})</span>}
                </div>
              </motion.div>
            )}
            {wait > 0 && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                <Timer size={14} className="animate-pulse" /> Задержка: {wait} с
              </motion.div>
            )}
          </AnimatePresence>

          <Button className="mt-5 w-full py-3" onClick={submit} disabled={busy || wait > 0}>
            {busy ? <Loader2 size={17} className="animate-spin" /> : null}
            {busy ? 'Проверка…' : 'Разблокировать'}
          </Button>
        </div>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-600">
          Хранилище зашифровано ключом, выведенным из мастер-пароля (scrypt + AES-256-GCM).
          <br />Пароль не хранится нигде, кроме вашей памяти.
        </p>
      </motion.div>

      {/* декоративный замок слева для широких экранов */}
      <motion.div
        className="pointer-events-none absolute left-[12%] top-1/2 hidden -translate-y-1/2 lg:block"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.6 }}
      >
        <div className="flex items-center gap-2 text-5xl opacity-20">
          <KeyRound size={180} strokeWidth={0.6} />
        </div>
      </motion.div>
    </div>
  )
}
