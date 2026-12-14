import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react'
import { Button, usePrefersReducedMotion } from '@/components/ui'
import { sv, svReady } from '@/lib/sv'
import type { DialogRequest } from '@/lib/types'

// Тематические подтверждения и предупреждения вместо системных окон Windows.
// Раньше здесь были window.confirm() и dialog.showMessageBoxSync() — светлые
// нативные окна, которые выбивались из тёмной темы. Теперь все вопросы к
// пользователю (из renderer и из main-процесса) показываются одним и тем же
// модальным окном в стиле приложения.

export type DialogTone = 'info' | 'warning' | 'danger' | 'success'

export interface ConfirmOptions {
  title?: string
  message?: string
  detail?: string
  tone?: DialogTone
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

interface DialogApi {
  /** Вопрос «да/нет»: true — подтвердил, false — отмена или Escape. */
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  /** Сообщение с одной кнопкой. */
  alert: (opts: ConfirmOptions) => Promise<void>
}

interface QueueItem {
  id: number
  kind: 'alert' | 'confirm'
  opts: ConfirmOptions
  resolve: (ok: boolean) => void
}

const DialogContext = createContext<DialogApi | null>(null)

export function useDialog(): DialogApi {
  const ctx = useContext(DialogContext)
  if (!ctx) throw new Error('useDialog используется вне DialogProvider')
  return ctx
}

export function useConfirm() {
  return useDialog().confirm
}

export function useAlert() {
  return useDialog().alert
}

const TONES: Record<DialogTone, { icon: React.ReactNode; box: string; glow: string }> = {
  info: {
    icon: <Info size={19} />,
    box: 'bg-vault-500/15 text-vault-300 ring-vault-500/25',
    glow: 'bg-vault-500/20',
  },
  warning: {
    icon: <AlertTriangle size={19} />,
    box: 'bg-amber-500/15 text-amber-300 ring-amber-500/25',
    glow: 'bg-amber-500/15',
  },
  danger: {
    icon: <ShieldAlert size={19} />,
    box: 'bg-rose-500/15 text-rose-300 ring-rose-500/25',
    glow: 'bg-rose-500/15',
  },
  success: {
    icon: <CheckCircle2 size={19} />,
    box: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/25',
    glow: 'bg-emerald-500/15',
  },
}

function DialogView({
  item,
  onConfirm,
  onCancel,
}: {
  item: QueueItem
  onConfirm: () => void
  onCancel: () => void
}) {
  const reduce = usePrefersReducedMotion()
  const { kind, opts } = item
  const isAlert = kind === 'alert'
  const tone: DialogTone = opts.tone || (opts.danger ? 'danger' : 'info')
  const t = TONES[tone] || TONES.info
  const danger = !!opts.danger || tone === 'danger'

  // Escape закрывает диалог и не должен «проваливаться» в окно под ним
  // (например, в открытый диалог «О программе»). Слушаем в фазе захвата.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.16 }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onMouseDown={onCancel}
    >
      <motion.div
        role="alertdialog"
        aria-modal="true"
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 420, damping: 32 }}
        onMouseDown={(e) => e.stopPropagation()}
        className="glass-strong relative w-full max-w-md overflow-hidden rounded-2xl shadow-soft"
      >
        {/* мягкое цветное пятно в углу — в тон важности сообщения */}
        <span
          className={`pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full blur-2xl ${t.glow}`}
          aria-hidden
        />
        <div className="relative flex items-start gap-3.5 px-6 pb-5 pt-6">
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 ${t.box}`}
            aria-hidden
          >
            {t.icon}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            {opts.title && (
              <h2 className="text-base font-bold leading-snug text-slate-100">{opts.title}</h2>
            )}
            {opts.message && (
              <p className={`text-[13px] leading-relaxed text-slate-300 ${opts.title ? 'mt-1.5' : ''}`}>
                {opts.message}
              </p>
            )}
            {opts.detail && (
              <p className="mt-2.5 whitespace-pre-line text-[12px] leading-relaxed text-slate-400">
                {opts.detail}
              </p>
            )}
          </div>
        </div>
        <div className="relative flex items-center justify-end gap-2.5 border-t border-white/[.07] bg-white/[.02] px-6 py-3.5">
          {!isAlert && (
            <Button variant="outline" onClick={onCancel}>
              {opts.cancelLabel || 'Отмена'}
            </Button>
          )}
          <Button autoFocus variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {opts.confirmLabel || 'Понятно'}
          </Button>
        </div>
      </motion.div>
    </motion.div>
  )
}

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const queueRef = useRef<QueueItem[]>([])
  const seqRef = useRef(0)
  const [current, setCurrent] = useState<QueueItem | null>(null)

  const add = useCallback((item: QueueItem) => {
    queueRef.current.push(item)
    setCurrent((c) => c ?? item)
  }, [])

  const finish = useCallback((ok: boolean) => {
    const item = queueRef.current.shift()
    if (item) item.resolve(ok)
    setCurrent(queueRef.current[0] ?? null)
  }, [])

  const api = useMemo<DialogApi>(
    () => ({
      confirm: (opts) =>
        new Promise<boolean>((resolve) => {
          add({ id: ++seqRef.current, kind: 'confirm', opts, resolve })
        }),
      alert: (opts) =>
        new Promise<void>((resolve) => {
          add({
            id: ++seqRef.current,
            kind: 'alert',
            opts: { ...opts, confirmLabel: opts.confirmLabel || 'Понятно' },
            resolve: () => resolve(),
          })
        }),
    }),
    [add],
  )

  // Запросы из main-процесса: подтверждение выхода в «Чужом ПК», ошибки
  // обновления и т. п. Ответ возвращаем по id через sv.dialog.respond.
  useEffect(() => {
    if (!svReady()) return
    const off = sv.events.onDialogRequest((req: DialogRequest) => {
      const kind = req.kind === 'alert' ? 'alert' : 'confirm'
      const opts: ConfirmOptions = {
        title: req.title,
        message: req.message,
        detail: req.detail,
        tone: req.tone,
        confirmLabel: req.confirmLabel || (kind === 'alert' ? 'Понятно' : 'OK'),
        cancelLabel: req.cancelLabel || 'Отмена',
        danger: req.danger,
      }
      add({
        id: ++seqRef.current,
        kind,
        opts,
        resolve: (ok) => {
          try {
            sv.dialog.respond(req.id, ok)
          } catch {
            // окно уже закрывается — ответ всё равно не нужен
          }
        },
      })
    })
    return off
  }, [add])

  return (
    <DialogContext.Provider value={api}>
      {children}
      <AnimatePresence>
        {current && (
          <DialogView
            key={current.id}
            item={current}
            onConfirm={() => finish(true)}
            onCancel={() => finish(current.kind === 'alert')}
          />
        )}
      </AnimatePresence>
    </DialogContext.Provider>
  )
}
