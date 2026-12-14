import React, { useState } from 'react'
import { ChevronDown, Laptop, Loader2, Plus, Trash2 } from 'lucide-react'
import { IconButton } from '@/components/ui'
import { useConfirm } from '@/components/Dialog'
import { useActions } from '@/store/store'

// Выбор локального хранилища (профиля). Показывается на экране блокировки и
// в мастере подключения: у каждого профиля своя база, свой SQLite и свой
// мастер-пароль, поэтому переключаться между ними можно без выхода из окна.
export function ProfilePicker({ disabled = false }: { disabled?: boolean }) {
  const { state, switchProfile, createProfile, removeProfile } = useActions()
  const confirm = useConfirm()
  const prof = state.profile
  const [busy, setBusy] = useState<string | null>(null)

  if (!prof) return null

  async function onSwitch(id: string) {
    if (!id || id === prof?.id || busy || disabled) return
    setBusy('switch')
    await switchProfile(id)
    setBusy(null)
  }

  async function onNew() {
    if (busy || disabled) return
    setBusy('create')
    await createProfile({ name: 'Новое хранилище' })
    setBusy(null)
  }

  async function onRemove() {
    if (!prof || busy || disabled) return
    const ok = await confirm({
      tone: 'danger',
      danger: true,
      title: `Удалить хранилище «${prof.name}»?`,
      message: 'Локальные данные этого хранилища будут удалены с компьютера',
      detail: 'Удалённая база (MySQL) останется нетронутой.',
      confirmLabel: 'Удалить',
      cancelLabel: 'Отмена',
    })
    if (!ok) return
    setBusy('remove')
    await removeProfile(prof.id || undefined)
    setBusy(null)
  }

  const off = !!busy || disabled

  return (
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Laptop size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <select
          value={prof.id || ''}
          onChange={(e) => onSwitch(e.target.value)}
          disabled={off}
          title="Локальное хранилище"
          className="field appearance-none py-2.5 pl-9 pr-8 text-xs"
        >
          {prof.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.guest ? ' · чужой ПК' : ''}
            </option>
          ))}
        </select>
        {busy ? (
          <Loader2 size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" />
        ) : (
          <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
        )}
      </div>
      <IconButton
        title="Новое хранилище"
        onClick={onNew}
        disabled={off}
        className="border border-white/10"
      >
        <Plus size={16} />
      </IconButton>
      {prof.profiles.length > 1 && (
        <IconButton
          title="Удалить это хранилище"
          onClick={onRemove}
          disabled={off}
          className="border border-white/10 text-slate-500 hover:text-rose-300"
        >
          <Trash2 size={16} />
        </IconButton>
      )}
    </div>
  )
}