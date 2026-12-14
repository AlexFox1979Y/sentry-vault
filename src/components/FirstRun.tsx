import React, { useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Eye, EyeOff, ShieldAlert, Check, Loader2, ArrowRight } from 'lucide-react'
import { Button, Logo, StrengthBar, useAutoFocus } from '@/components/ui'
import { strength } from '@/lib/strength'
import { useActions } from '@/store/store'

const STEPS = ['intro', 'password', 'confirm']

export function FirstRun() {
  const { createMaster } = useActions()
  const [step, setStep] = useState(0)
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ack, setAck] = useState(false)
  const ref = useAutoFocus<HTMLInputElement>()

  const st = useMemo(() => strength(pw), [pw])
  const s = STEPS[step]

  async function finish() {
    if (pw.length < 8) {
      setError('Мастер-пароль должен быть не короче 8 символов')
      return
    }
    if (pw !== confirm) {
      setError('Пароли не совпадают')
      return
    }
    setBusy(true)
    const r = await createMaster(pw)
    if (!r.ok) {
      setError(r.message || 'Не удалось создать хранилище')
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
        <div className="mb-8 flex items-center gap-3">
          <Logo size={48} animated />
          <div>
            <h1 className="text-2xl font-extrabold text-slate-100">Создание хранилища</h1>
            <p className="text-sm text-slate-500">Настраиваем шифрование ваших данных</p>
          </div>
        </div>

        {/* Прогресс */}
        <div className="mb-8 flex gap-2">
          {STEPS.map((_, i) => (
            <div key={i} className={`h-1 flex-1 rounded-full transition-all duration-500 ${i <= step ? 'bg-vault-500' : 'bg-white/10'}`} />
          ))}
        </div>

        <AnimatePresence mode="wait">
          {s === 'intro' && (
            <motion.div key="intro" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} className="space-y-5">
              <div className="flex items-start gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/[.08] p-4 text-sm text-rose-200">
                <ShieldAlert size={20} className="mt-0.5 shrink-0" />
                <div className="space-y-1.5 text-[13px] leading-relaxed">
                  <p>
                    Мастер-пароль — <b>единственный ключ</b> к вашим данным. Данные шифруются на этом устройстве, и без
                    мастер-пароля их невозможно восстановить — ни мы, ни база данных его не знают.
                  </p>
                  <p>Рекомендуем длинную фразу, которую вы нигде больше не используете.</p>
                </div>
              </div>
              <Button variant="soft" className="w-full" onClick={() => setStep(1)}>
                Понятно, продолжаем <ArrowRight size={16} />
              </Button>
            </motion.div>
          )}

          {s === 'password' && (
            <motion.form
              key="password"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              onSubmit={(e) => { e.preventDefault(); if (pw.length >= 8) setStep(2); else setError('Мастер-пароль должен быть не короче 8 символов') }}
              className="space-y-4"
            >
              <div className="relative">
                <input
                  ref={ref}
                  type={show ? 'text' : 'password'}
                  className="field py-3.5 pr-12 text-base mono"
                  value={pw}
                  placeholder="Придумайте мастер-пароль"
                  onChange={(e) => { setPw(e.target.value); setError(null) }}
                  autoComplete="new-password"
                />
                <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white">
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-slate-400">Надёжность</span>
                  <span className={`font-semibold ${st.score >= 3 ? 'text-emerald-300' : st.score >= 2 ? 'text-amber-300' : 'text-rose-300'}`}>{st.label || '—'}</span>
                </div>
                <StrengthBar score={st.score} />
                {st.hints.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                    {st.hints.map((h) => <li key={h}>· {h}</li>)}
                  </ul>
                )}
              </div>
              {error && <div className="text-xs text-rose-400">{error}</div>}
              <Button type="submit" className="w-full" disabled={pw.length < 8}>Далее</Button>
            </motion.form>
          )}

          {s === 'confirm' && (
            <motion.form
              key="confirm"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              onSubmit={(e) => { e.preventDefault(); finish() }}
              className="space-y-4"
            >
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-400">Повторите мастер-пароль</span>
                <input
                  type={show ? 'text' : 'password'}
                  className="field py-3.5 text-base mono"
                  value={confirm}
                  placeholder="••••••••••••"
                  onChange={(e) => { setConfirm(e.target.value); setError(null) }}
                />
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs text-slate-300">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-vault-500" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>Я понимаю, что без мастер-пароля данные невосстановимы, и сохранил его в надёжном месте.</span>
              </label>
              {error && <div className="text-xs text-rose-400">{error}</div>}
              <Button type="submit" className="w-full" disabled={busy || !ack || confirm.length === 0}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                {busy ? 'Шифруем…' : 'Создать хранилище'}
              </Button>
              <button type="button" onClick={() => setStep(1)} className="mx-auto block text-xs text-slate-500 hover:text-slate-300">← Изменить пароль</button>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
