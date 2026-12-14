import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Search, Plus, Star, Trash2, Settings, RefreshCw, ArrowUpAZ, Clock3, Check,
  Copy, Eye, EyeOff, ExternalLink, MoreVertical, Pencil, History, Ghost as GhostIcon,
  Tag, ChevronDown,
} from 'lucide-react'
import { Button, IconButton, LockMark, Segmented } from '@/components/ui'
import { useActions, useStore } from '@/store/store'
import type { ListItem } from '@/lib/types'
import { avatarColor, initials, timeAgo } from '@/lib/format'
import { ItemCard } from './ItemCard'
import { ItemForm } from './ItemForm'
import { GeneratorPanel } from './GeneratorPanel'
import { SettingsView } from './SettingsView'
import { TrashView } from './TrashView'

/* ------------------------------------------------------------------ */
/* Строка записи в списке                                               */
/* ------------------------------------------------------------------ */
function ItemRow({ item, active, onClick }: { item: ListItem; active: boolean; onClick: () => void }) {
  const { copyToClipboard, toggleFavorite } = useActions()
  return (
    <motion.button
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.18 }}
      onClick={onClick}
      className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 ${
        active
          ? 'bg-vault-500/15 ring-1 ring-vault-500/40'
          : 'hover:bg-white/[.05]'
      }`}
    >
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[13px] font-bold text-white"
        style={{ background: avatarColor(item.name) }}
      >
        {initials(item.name)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-semibold text-slate-100">{item.name}</div>
        <div className="truncate text-xs text-slate-500">
          {item.username || item.url || '·'}
          <span className="mx-1 opacity-40">·</span>
          {timeAgo(item.updatedAt)}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
        <button
          onClick={(e) => { e.stopPropagation(); copyToClipboard(item.username || '', 'Логин') }}
          title="Копировать логин"
          className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <Copy size={13} />
        </button>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); toggleFavorite(item.id) }}
        title="В избранное"
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors ${
          item.favorite ? 'text-amber-400' : 'text-slate-600 hover:text-slate-300'
        }`}
      >
        <Star size={14} fill={item.favorite ? 'currentColor' : 'none'} />
      </button>
    </motion.button>
  )
}

/* ------------------------------------------------------------------ */
/* Сайдбар                                                              */
/* ------------------------------------------------------------------ */
function Sidebar({
  onPlus,
  onOpenSettings,
  onOpenTrash,
}: {
  onPlus: () => void
  onOpenSettings: () => void
  onOpenTrash: () => void
}) {
  const { state, set } = useStore()
  const { refresh, select } = useActions()
  const [busy, setBusy] = useState(false)
  const [tagOpen, setTagOpen] = useState(false)

  const tagCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of state.items) for (const t of i.tags) m.set(t, (m.get(t) || 0) + 1)
    return m
  }, [state.items])

  const filtered = useMemo(() => {
    let list = [...state.items]
    if (state.onlyFavorites) list = list.filter((i) => i.favorite)
    if (state.tagFilter) list = list.filter((i) => i.tags.includes(state.tagFilter!))
    const q = state.search.trim().toLowerCase()
    if (q) {
      list = list.filter((i) =>
        [i.name, i.username, i.url].filter(Boolean).some((f) => f.toLowerCase().includes(q)),
      )
    }
    switch (state.sortBy) {
      case 'name':
        list.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        break
      case 'created':
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
        break
      default:
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    }
    return list
  }, [state.items, state.onlyFavorites, state.tagFilter, state.search, state.sortBy])

  const allTags = useMemo(() => Array.from(tagCounts.keys()).sort(), [tagCounts])

  return (
    <div className="flex h-full w-[380px] shrink-0 flex-col border-r border-white/[.06] bg-white/[.015]">
      {/* поиск + действия */}
      <div className="space-y-2.5 p-3 pb-2">
        <div className="flex items-center gap-1.5">
          <Button variant="primary" className="flex-1" onClick={onPlus}>
            <Plus size={16} /> Добавить
          </Button>
          <IconButton title="Обновить" className="border border-white/10 bg-white/[.03]" onClick={async () => { setBusy(true); await refresh(); setBusy(false) }}>
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
          </IconButton>
          <IconButton title="Корзина" onClick={onOpenTrash}>
            <Trash2 size={15} />
          </IconButton>
          <IconButton title="Настройки" onClick={onOpenSettings}>
            <Settings size={15} />
          </IconButton>
        </div>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={state.search}
            onChange={(e) => set({ search: e.target.value })}
            placeholder="Поиск…  Ctrl+F"
            className="field pl-9"
          />
        </div>

        {/* теги — выпадающий список вправо */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setTagOpen((o) => !o)}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
              state.tagFilter || state.onlyFavorites
                ? 'border-vault-500/50 bg-vault-500/15 text-vault-200'
                : 'border-white/10 bg-white/[.03] text-slate-300 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2">
              <Tag size={15} />
              <span className="truncate">
                {state.onlyFavorites ? 'Избранное' : state.tagFilter || 'Все теги'}
              </span>
            </span>
            <ChevronDown size={15} className={`shrink-0 transition-transform ${tagOpen ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {tagOpen && (
              <motion.div
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.14 }}
                className="glass-strong absolute left-full top-0 z-40 ml-2 w-60 overflow-hidden rounded-xl p-1.5 shadow-soft"
              >
                <div className="max-h-80 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => { set({ tagFilter: null, onlyFavorites: false }); setTagOpen(false) }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                      !state.tagFilter && !state.onlyFavorites ? 'bg-vault-500/15 text-slate-100' : 'text-slate-300 hover:bg-white/[.07] hover:text-white'
                    }`}
                  >
                    <span>Все</span>
                    <span className="text-[11px] opacity-60">{state.items.length}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { set({ onlyFavorites: !state.onlyFavorites, tagFilter: null }); setTagOpen(false) }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                      state.onlyFavorites ? 'bg-vault-500/15 text-slate-100' : 'text-slate-300 hover:bg-white/[.07] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2"><Star size={13} /> Избранное</span>
                  </button>

                  {allTags.length > 0 && <div className="mx-2 my-1.5 h-px bg-white/[.08]" />}

                  {allTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => { set({ tagFilter: state.tagFilter === t ? null : t, onlyFavorites: false }); setTagOpen(false) }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                        state.tagFilter === t ? 'bg-vault-500/15 text-slate-100' : 'text-slate-300 hover:bg-white/[.07] hover:text-white'
                      }`}
                    >
                      <span className="truncate">#{t}</span>
                      <span className="ml-2 shrink-0 text-[11px] text-slate-500">{tagCounts.get(t)}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {tagOpen && <div className="fixed inset-0 z-30" onClick={() => setTagOpen(false)} />}
        </div>

        {/* сортировка — отдельной строкой на всю ширину */}
        <div className="pt-0.5">
          <Segmented
            className="w-full"
            value={state.sortBy}
            onChange={(v) => set({ sortBy: v })}
            options={[
              { value: 'updated', label: 'Недавние' },
              { value: 'name', label: 'Имя' },
            ]}
          />
        </div>
      </div>

      {/* результат */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="rounded-2xl border border-dashed border-white/10 p-4 text-slate-600">
              <GhostIcon size={28} />
            </div>
            <p className="text-sm text-slate-500">
              {state.search || state.tagFilter || state.onlyFavorites ? 'Ничего не найдено' : 'Нет ни одной записи'}
            </p>
            {(state.search || state.tagFilter || state.onlyFavorites) ? (
              <Button variant="ghost" className="text-xs" onClick={() => set({ search: '', tagFilter: null, onlyFavorites: false })}>
                Сбросить фильтры
              </Button>
            ) : (
              <Button variant="soft" className="text-xs" onClick={onPlus}>Добавить первую запись</Button>
            )}
          </div>
        ) : (
          <motion.div className="space-y-0.5" layout>
            <AnimatePresence initial={false}>
              {filtered.map((i) => (
                <ItemRow key={i.id} item={i} active={i.id === state.selectedId} onClick={() => select(i.id)} />
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </div>

      <div className="border-t border-white/[.05] px-3 py-2 text-[11px] text-slate-600">
        Записей: {state.items.length}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Vault screen                                                         */
/* ------------------------------------------------------------------ */
export function VaultScreen({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { state, set } = useStore()
  const { select } = useActions()
  const [formOpen, setFormOpen] = useState<{ mode: 'create' | 'edit'; item?: any } | null>(null)

  // Ctrl+N открывает форму создания
  useEffect(() => {
    const fn = () => setFormOpen((f) => f ?? { mode: 'create' })
    window.addEventListener('sv:new-record', fn)
    return () => window.removeEventListener('sv:new-record', fn)
  }, [])

  // авто-выбор первой записи (только для автоматического скриншота)
  const autoSelected = useRef(false)
  useEffect(() => {
    if (!autoSelected.current && (window as any).sv?.demoFlags?.autoSelect && state.items.length > 0) {
      autoSelected.current = true
      setTimeout(() => select(state.items[0].id), 900)
    }
  }, [state.items])

  return (
    <div className="relative flex h-full min-h-0">
      <Sidebar
        onPlus={() => setFormOpen({ mode: 'create' })}
        onOpenSettings={onOpenSettings}
        onOpenTrash={() => set({ screen: 'trash' })}
      />

      {/* деталь */}
      <div className="relative min-w-0 flex-1">
        {state.selectedId ? (
          <ItemCard onEdit={(item) => setFormOpen({ mode: 'edit', item })} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-5 p-8 text-center">
            <LockMark size={88} />
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.35 }}
            >
              <p className="text-lg font-semibold text-slate-200">Выберите запись</p>
              <p className="mt-1 text-sm text-slate-500">Кликните на запись слева или создайте новую</p>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.35 }}
            >
              <Button variant="soft" onClick={() => setFormOpen({ mode: 'create' })}>
                <Plus size={15} /> Создать запись
              </Button>
            </motion.div>
          </div>
        )}
      </div>

      {/* слои */}
      <AnimatePresence>
        {(formOpen?.mode === 'edit' && formOpen.item) && (
          <ItemForm
            key={`edit-${formOpen.item.id}`}
            initial={formOpen.item}
            onClose={() => setFormOpen(null)}
          />
        )}
        {formOpen?.mode === 'create' && <ItemForm key="create" onClose={() => setFormOpen(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {state.generatorOpen && <GeneratorPanel key="gen" onClose={() => set({ generatorOpen: false })} />}
      </AnimatePresence>
    </div>
  )
}
