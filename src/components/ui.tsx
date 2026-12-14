import React, { useEffect, useId, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X, ShieldCheck } from 'lucide-react'

/* ------------------------------------------------------------------ */
/* Логотип                                                             */
/* ------------------------------------------------------------------ */
export function Logo({ size = 36, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <motion.div
      animate={animated ? { rotate: [0, -8, 8, 0] } : {}}
      transition={{ duration: 0.8, repeat: 1 }}
      className="relative grid place-items-center rounded-2xl text-white"
      style={{
        width: size,
        height: size,
        background: 'linear-gradient(135deg, rgb(var(--ac-from)) 0%, rgb(var(--ac-to)) 55%, rgb(var(--ac-to2)) 100%)',
        boxShadow: '0 10px 30px -8px var(--ac-glow)',
      }}
    >
      <ShieldCheck size={size * 0.55} strokeWidth={2.4} />
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/* Крупный логотип для экрана блокировки и заставки                     */
/* ------------------------------------------------------------------ */
// Тот же знак, что и в шапке (градиентный квадрат со щитом), но крупно и
// с движением: ореол, две орбиты в разные стороны, блеск по плитке и
// лёгкое «дыхание». При системной настройке «уменьшить движение»
// остаётся только статичная картинка.
export function usePrefersReducedMotion() {
  const [reduce, setReduce] = React.useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduce(mq.matches)
    const on = (e: MediaQueryListEvent) => setReduce(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduce
}

export function LogoHero({ size = 96 }: { size?: number }) {
  const reduce = usePrefersReducedMotion()
  const s = size
  // Контейнер с запасом: орбиты не должны налезать на текст под логотипом
  const box = Math.round(s * 1.72)
  const orbit = Math.round(s * 1.52)

  return (
    <div className="relative grid place-items-center" style={{ width: box, height: box }} aria-hidden>
      {/* мягкое свечение вокруг знака */}
      <motion.span
        className="pointer-events-none absolute rounded-full"
        style={{
          width: s * 1.9,
          height: s * 1.9,
          background: 'radial-gradient(circle, var(--ac-glow) 0%, transparent 62%)',
        }}
        animate={reduce ? { opacity: 0.42 } : { opacity: [0.3, 0.55, 0.3], scale: [0.92, 1.05, 0.92] }}
        transition={{ duration: 4.6, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* внешняя орбита: редкий пунктир + яркая дуга */}
      <motion.svg
        className="pointer-events-none absolute"
        width={orbit}
        height={orbit}
        viewBox="0 0 100 100"
        animate={reduce ? {} : { rotate: 360 }}
        transition={{ duration: 30, repeat: Infinity, ease: 'linear' }}
      >
        <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(var(--ac300) / 0.13)" strokeWidth="0.5" strokeDasharray="1.2 6.5" />
        <circle
          cx="50" cy="50" r="46" fill="none" strokeWidth="1.1" strokeLinecap="round"
          stroke="rgb(var(--ac300) / 0.55)"
          strokeDasharray="26 263"
        />
      </motion.svg>

      {/* внутренняя орбита: вращается в обратную сторону */}
      <motion.svg
        className="pointer-events-none absolute"
        width={Math.round(s * 1.26)}
        height={Math.round(s * 1.26)}
        viewBox="0 0 100 100"
        animate={reduce ? {} : { rotate: -360 }}
        transition={{ duration: 19, repeat: Infinity, ease: 'linear' }}
      >
        <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(var(--ac-to) / 0.14)" strokeWidth="0.6" />
        <circle
          cx="50" cy="50" r="46" fill="none" strokeWidth="0.9" strokeLinecap="round"
          stroke="rgb(var(--ac-to2) / 0.55)"
          strokeDasharray="10 279"
        />
      </motion.svg>

      {/* сама плитка: вход пружиной, дальше — дыхание */}
      <motion.div
        animate={reduce ? {} : { y: [0, -2.5, 0], scale: [1, 1.025, 1] }}
        transition={{ duration: 5.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <motion.div
          initial={{ scale: 0.7, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 190, damping: 15 }}
          className="relative grid place-items-center overflow-hidden text-white ring-1 ring-white/25"
          style={{
            width: s,
            height: s,
            borderRadius: Math.round(s * 0.3),
            background:
              'linear-gradient(135deg, rgb(var(--ac-from)) 0%, rgb(var(--ac-to)) 55%, rgb(var(--ac-to2)) 100%)',
            boxShadow:
              '0 18px 44px -14px var(--ac-glow), inset 0 1px 0 rgba(255,255,255,.42), inset 0 -16px 26px -16px rgba(0,0,0,.5)',
          }}
        >
          <ShieldCheck
            size={s * 0.52}
            strokeWidth={2.1}
            style={{ filter: 'drop-shadow(0 3px 8px rgba(0,0,0,.35))' }}
          />
          {/* мягкий бегущий блик наискось */}
          {!reduce && (
            <motion.span
              className="pointer-events-none absolute -inset-y-4 -left-1/3 w-1/3"
              style={{
                transform: 'rotate(18deg)',
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,.10) 30%, rgba(255,255,255,.38) 50%, rgba(255,255,255,.10) 70%, transparent 100%)',
                filter: 'blur(6px)',
              }}
              animate={{ x: ['-120%', '420%'] }}
              transition={{ duration: 1.5, repeat: Infinity, repeatDelay: 3.2, ease: 'easeInOut' }}
            />
          )}
        </motion.div>
      </motion.div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Анимированный замок для пустой области (запись не выбрана)           */
/* ------------------------------------------------------------------ */
// Плитка в стиле логотипа, но нейтральная: пунктирная орбита, дышащее
// свечение, замок «вдыхает» и раз в несколько секунд щёлкает дужкой —
// она приподнимается и опускается, а замочная скважина вспыхивает акцентом.
export function LockMark({ size = 88 }: { size?: number }) {
  const reduce = usePrefersReducedMotion()
  const s = size
  const box = Math.round(s * 1.66)

  return (
    <div className="relative grid place-items-center" style={{ width: box, height: box }} aria-hidden>
      {/* свечение под плиткой */}
      <motion.span
        className="pointer-events-none absolute rounded-full"
        style={{
          width: s * 1.7,
          height: s * 1.7,
          background: 'radial-gradient(circle, rgb(var(--ac500) / 0.20) 0%, transparent 64%)',
        }}
        animate={reduce ? { opacity: 0.5 } : { opacity: [0.35, 0.65, 0.35], scale: [0.9, 1.06, 0.9] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* медленная пунктирная орбита */}
      <motion.svg
        className="pointer-events-none absolute"
        width={Math.round(s * 1.56)}
        height={Math.round(s * 1.56)}
        viewBox="0 0 100 100"
        animate={reduce ? {} : { rotate: 360 }}
        transition={{ duration: 44, repeat: Infinity, ease: 'linear' }}
      >
        <circle cx="50" cy="50" r="47" fill="none" stroke="rgb(var(--ac300) / 0.09)" strokeWidth="0.5" strokeDasharray="1 7.6" />
        <circle cx="50" cy="50" r="47" fill="none" stroke="rgb(var(--ac300) / 0.38)" strokeWidth="0.7" strokeLinecap="round" strokeDasharray="16 279" />
      </motion.svg>

      {/* плитка */}
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 190, damping: 20 }}
        className="relative grid place-items-center rounded-3xl border border-white/10 bg-white/[.03]"
        style={{ width: s, height: s, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.06)' }}
      >
        <motion.svg
          width={s * 0.5}
          height={s * 0.5}
          viewBox="0 0 24 24"
          fill="none"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-slate-500"
          animate={reduce ? {} : { scale: [1, 1.035, 1] }}
          transition={{ duration: 4.6, repeat: Infinity, ease: 'easeInOut' }}
        >
          {/* дужка: «щёлкает» раз в несколько секунд */}
          <motion.path
            d="M7.6 10.6V8a4.4 4.4 0 0 1 8.8 0v2.6"
            stroke="currentColor"
            animate={reduce ? {} : { y: [0, -1.9, 0] }}
            transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 3.6, ease: 'easeInOut' }}
          />
          {/* корпус */}
          <rect x="4" y="10.6" width="16" height="10.2" rx="2.7" stroke="currentColor" />
          {/* замочная скважина — вспыхивает вместе со щелчком */}
          <motion.g
            animate={reduce ? { opacity: 0.75 } : { opacity: [0.28, 1, 0.28] }}
            transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 3.6, ease: 'easeInOut' }}
          >
            <circle cx="12" cy="14.4" r="1.15" fill="rgb(var(--ac400))" stroke="none" />
            <path d="M12 14.9v2.6" stroke="rgb(var(--ac400))" strokeWidth="1.5" />
          </motion.g>
        </motion.svg>
      </motion.div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Кнопки                                                               */
/* ------------------------------------------------------------------ */
type BtnVariant = 'primary' | 'ghost' | 'outline' | 'danger' | 'soft'

export function Button({
  variant = 'primary',
  className = '',
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 select-none disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap'
  const variants: Record<BtnVariant, string> = {
    primary:
      'text-white hover:brightness-110 active:scale-[.98]',
    outline:
      'border border-white/12 text-slate-200 hover:bg-white/[.06] hover:border-white/20 active:scale-[.98]',
    ghost: 'text-slate-300 hover:bg-white/[.07] hover:text-white active:scale-[.98]',
    soft: 'bg-vault-500/15 text-vault-300 hover:bg-vault-500/25 active:scale-[.98]',
    danger: 'bg-rose-500/90 text-white hover:bg-rose-500 active:scale-[.98] shadow-[0_10px_26px_-10px_rgba(244,63,94,.8)]',
  }
  if (variant === 'primary') className += ' btn-primary'
  return (
    <button className={`${base} ${variants[variant]} ${className}`} {...rest}>
      {children}
    </button>
  )
}

export function IconButton({
  className = '',
  title,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      title={title}
      className={`grid place-items-center rounded-lg p-2 text-slate-400 transition-all duration-150 hover:bg-white/[.08] hover:text-slate-100 active:scale-95 ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Переключатель                                                        */
/* ------------------------------------------------------------------ */
export function Toggle({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: string
  desc?: string
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="group flex w-full items-center justify-between gap-4 text-left"
    >
      <div>
        {label && <div className="text-sm font-medium text-slate-200">{label}</div>}
        {desc && <div className="mt-0.5 text-xs text-slate-500">{desc}</div>}
      </div>
      <span
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? 'bg-vault-500 shadow-[0_0_14px_var(--ac-glow)]' : 'bg-white/10'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Чип (тег)                                                            */
/* ------------------------------------------------------------------ */
export function Chip({
  active = false,
  onClick,
  children,
  tone = 'accent',
  onRemove,
}: {
  active?: boolean
  onClick?: () => void
  children: React.ReactNode
  tone?: 'accent' | 'neutral' | 'mint' | 'rose' | 'amber'
  onRemove?: () => void
}) {
  const tones: Record<string, string> = {
    accent: 'bg-vault-500/20 text-vault-300 border-vault-500/30',
    neutral: 'bg-white/[.06] text-slate-300 border-white/10',
    mint: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  }
  return (
    <motion.span
      layout
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.6, opacity: 0 }}
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all duration-150 ${
        active ? 'ring-1 ring-vault-400/60 brightness-110' : ''
      } ${tones[tone]}`}
    >
      {onRemove ? (
        <>
          <span>#{children}</span>
          <button className="hover:text-white" onClick={(e) => { e.stopPropagation(); onRemove() }}>
            <X size={12} />
          </button>
        </>
      ) : (
        <span>#{children}</span>
      )}
    </motion.span>
  )
}

/* ------------------------------------------------------------------ */
/* Модальное окно                                                       */
/* ------------------------------------------------------------------ */
export function Modal({
  open,
  onClose,
  children,
  width = 'max-w-xl',
  closeOnBackdrop = true,
}: {
  open: boolean
  onClose: () => void
  children: React.ReactNode
  width?: string
  closeOnBackdrop?: boolean
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    if (open) window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 pt-[9vh] bg-black/70"
          onMouseDown={closeOnBackdrop ? onClose : undefined}
        >
          <motion.div
            initial={{ y: 26, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 20, scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onMouseDown={(e) => e.stopPropagation()}
            className={`glass-strong rounded-2xl w-full ${width} shadow-soft`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between border-b border-white/[.08] px-6 py-4">
      <div>
        <h2 className="text-base font-bold text-slate-100">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      <IconButton onClick={onClose} title="Закрыть">
        <X size={18} />
      </IconButton>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Поле формы                                                           */
/* ------------------------------------------------------------------ */
export function Field({
  label,
  children,
  hint,
  error,
  required,
}: {
  label: string
  children: React.ReactNode
  hint?: string
  error?: string
  required?: boolean
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between text-xs font-medium text-slate-400">
        <span>
          {label}
          {required && <span className="ml-0.5 text-rose-400">*</span>}
        </span>
        {hint && <span className="text-[11px] text-slate-600">{hint}</span>}
      </span>
      {children}
      {error && <span className="mt-1 block text-xs text-rose-400">{error}</span>}
    </label>
  )
}

/* ------------------------------------------------------------------ */
/* Индикатор надёжности пароля                                          */
/* ------------------------------------------------------------------ */
export function StrengthBar({ score }: { score: number }) {
  const colors = ['bg-rose-500', 'bg-orange-400', 'bg-amber-400', 'bg-lime-400', 'bg-emerald-400']
  return (
    <div className="flex gap-1">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={`h-1 flex-1 rounded-full transition-all duration-500 ${i < score ? colors[score] : 'bg-white/10'}`} />
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Сегментированный контрол                                             */
/* ------------------------------------------------------------------ */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  const layoutId = useId()
  return (
    <div className={`inline-flex rounded-xl border border-white/10 bg-white/[.04] p-1 ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`relative rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            value === o.value ? 'text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {value === o.value && (
            <motion.span
              layoutId={layoutId}
              className="absolute inset-0 rounded-lg bg-vault-500/80 shadow-[0_4px_14px_-4px_var(--ac-glow)]"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative z-10">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Спиннер                                                              */
/* ------------------------------------------------------------------ */
export function Spinner({ size = 20 }: { size?: number }) {
  return (
    <motion.div
      animate={{ rotate: 360 }}
      transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }}
      className="rounded-full border-2 border-white/20 border-t-vault-400"
      style={{ width: size, height: size }}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Автофокусовое поле                                                   */
/* ------------------------------------------------------------------ */
export function useAutoFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
}
