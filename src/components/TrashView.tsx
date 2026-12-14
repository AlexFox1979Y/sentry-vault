import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Trash2, RotateCcw, X, Ghost as GhostIcon, Archive } from 'lucide-react'
import { Button, IconButton } from '@/components/ui'
import { useActions } from '@/store/store'
import { sv } from '@/lib/sv'
import type { VaultItem } from '@/lib/types'
import { avatarColor, initials, formatDateTime } from '@/lib/format'

export function TrashView({ onClose, onOpenSettings }: { onClose: () => void; onOpenSettings: () => void }) {
  const { restoreItem, purgeItem, toast, state, set } = useActions()
  const [items, setItems] = useState<VaultItem[] | null>(null)
  const [confirmPurge, setConfirmPurge] = useState<string | null>(null)

  async function load() {
    try {
      const list = await sv.vault.list(true)
      const full = await Promise.all(list.map((i) => sv.vault.get(i.id)))
      setItems(full.filter((i) => i.deleted))
    } catch {
      setItems([])
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function restore(id: string) {
    await restoreItem(id)
    setItems((cur) => cur?.filter((i) => i.id !== id) || null)
  }

  async function purge(id: string) {
    await purgeItem(id)
    setConfirmPurge(null)
    setItems((cur) => cur?.filter((i) => i.id !== id) || null)
  }

  async function emptyTrash() {
    if (!items) return
    for (const i of items) await purgeItem(i.id)
    setItems([])
    toast({ kind: 'success', title: 'Корзина очищена' })
  }

  return (
    <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="absolute inset-0 z-10 flex flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/[.07] bg-white/[.02] px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
          <Archive size={17} className="text-vault-300" /> Корзина
          {items && items.length > 0 && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-normal text-slate-400">{items.length}</span>}
        </h2>
        <div className="flex items-center gap-2">
          {items && items.length > 0 && (
            <Button variant="ghost" className="px-3 py-1.5 text-xs text-slate-400" onClick={emptyTrash}>
              <Trash2 size={13} /> Очистить корзину
            </Button>
          )}
          <IconButton onClick={onClose} title="Назад"><X size={18} /></IconButton>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {items === null ? (
          <div className="grid h-full place-items-center"><span className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-vault-400" /></div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div className="rounded-3xl border border-dashed border-white/10 p-6 text-slate-600"><GhostIcon size={34} /></div>
            <p className="text-sm text-slate-500">Корзина пуста</p>
            <Button variant="soft" className="text-xs" onClick={onClose}>Вернуться к записям</Button>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-2">
            {items.map((i, idx) => (
              <motion.div
                key={i.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
                className="glass flex items-center gap-3 rounded-xl p-3"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-sm font-bold text-white" style={{ background: avatarColor(i.name) }}>
                  {initials(i.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-100">{i.name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {i.username} · удалена {formatDateTime(i.createdAt)}
                  </div>
                </div>
                <Button variant="outline" className="px-3 py-1.5 text-xs" onClick={() => restore(i.id)}>
                  <RotateCcw size={13} /> Восстановить
                </Button>
                <Button variant="ghost" className="px-2 py-1.5 text-xs text-rose-300" onClick={() => setConfirmPurge(i.id)}>
                  Удалить
                </Button>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {confirmPurge && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-4" onClick={() => setConfirmPurge(null)}>
          <motion.div initial={{ scale: 0.92, y: 12 }} animate={{ scale: 1, y: 0 }} onClick={(e) => e.stopPropagation()} className="glass-strong w-full max-w-sm rounded-2xl p-6 shadow-soft">
            <div className="mb-3 text-lg font-bold text-slate-100">Удалить безвозвратно?</div>
            <p className="text-sm text-slate-400">Запись будет удалена навсегда и не сможет быть восстановлена.</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmPurge(null)}>Отмена</Button>
              <Button variant="danger" onClick={() => purge(confirmPurge)}>Удалить навсегда</Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </motion.div>
  )
}
