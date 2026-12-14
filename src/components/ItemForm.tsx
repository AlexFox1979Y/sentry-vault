import React, { useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, Eye, EyeOff, Dices, Copy, Check, Trash2, Plus, RefreshCw, Save, AlertTriangle, KeyRound, Mail, Tag,
} from 'lucide-react'
import { Button, Field, IconButton, Modal, ModalHeader, StrengthBar } from '@/components/ui'
import { useActions } from '@/store/store'
import type { CustomField, VaultItem } from '@/lib/types'
import { strength } from '@/lib/strength'
import { generatePassword } from '@/lib/generator'

function uid() {
  return `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function ItemForm({
  initial,
  onClose,
}: {
  initial?: VaultItem
  onClose: () => void
}) {
  const { createItem, updateItem, trashItem, state } = useActions()
  const isEdit = !!initial

  const [name, setName] = useState(initial?.name || '')
  const [username, setUsername] = useState(initial?.username || '')
  const [password, setPassword] = useState(initial?.password || '')
  const [email, setEmail] = useState(initial?.email || '')
  const [apiKey, setApiKey] = useState(initial?.apiKey || '')
  const [showApi, setShowApi] = useState(false)
  const [url, setUrl] = useState(initial?.url || '')
  const [notes, setNotes] = useState(initial?.notes || '')
  const [totpSecret, setTotpSecret] = useState(initial?.totpSecret || '')
  const [tags, setTags] = useState<string[]>(initial?.tags || [])
  const [tagInput, setTagInput] = useState('')
  const [tagListOpen, setTagListOpen] = useState(false)
  const [fields, setFields] = useState<CustomField[]>(initial?.customFields || [])
  const [showPw, setShowPw] = useState(false)
  const [showGen, setShowGen] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)

  const st = useMemo(() => strength(password), [password])

  const markDirty = () => setDirty(true)

  async function save() {
    const errs: Record<string, string> = {}
    if (!name.trim()) errs.name = 'Название обязательно'
    if (Object.keys(errs).length) {
      setErrors(errs)
      return
    }
    setSaving(true)
    const payload = {
      name: name.trim(),
      username: username.trim(),
      password,
      email: email.trim(),
      apiKey: apiKey.trim(),
      url: url.trim(),
      notes: notes.trim(),
      totpSecret: totpSecret.trim(),
      tags,
      customFields: fields.filter((f) => f.label.trim() || f.value),
    }
    if (isEdit && initial) {
      await updateItem(initial.id, payload)
    } else {
      await createItem(payload)
    }
    setSaving(false)
    onClose()
  }

  function requestClose() {
    if (dirty) setConfirmClose(true)
    else onClose()
  }

  function addTag() {
    const t = tagInput.trim().replace(/^#/, '')
    if (t && !tags.includes(t)) setTags([...tags, t])
    setTagInput('')
  }

  function addField(type: 'text' | 'password' | 'otp' = 'text') {
    setFields([...fields, { id: uid(), label: '', value: '', type }])
  }

  // существующие теги из всех записей (для быстрого выбора)
  const existingTags = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of state.items) for (const t of i.tags) m.set(t, (m.get(t) || 0) + 1)
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ru'))
  }, [state.items])

  const availableTags = existingTags.filter(([t]) => !tags.includes(t))

  function addTagFromList(t: string) {
    if (t && !tags.includes(t)) setTags([...tags, t])
  }

  const genNewPw = () => setPassword(generatePassword(18, { upper: true, lower: true, digits: true, symbols: true, excludeSimilar: true }))

  return (
    <Modal open onClose={requestClose} width="max-w-2xl">
      <ModalHeader
        title={isEdit ? 'Редактирование записи' : 'Новая запись'}
        subtitle={isEdit ? name || '—' : 'Добавьте логин, пароль и метаданные'}
        onClose={requestClose}
      />

      <div className="grid max-h-[60vh] grid-cols-1 gap-4 overflow-y-auto overflow-x-hidden p-6 sm:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Field label="Название" required error={errors.name}>
            <input className="field" value={name} onChange={(e) => { setName(e.target.value); markDirty(); setErrors({ ...errors, name: '' }) }} placeholder="Например: GitHub" />
          </Field>
          <Field label="Логин">
            <div className="relative">
              <input className="field pr-12" value={username} onChange={(e) => { setUsername(e.target.value); markDirty() }} placeholder="user@mail.ru" />
              {username && (
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                  onClick={() => navigator.clipboard.writeText(username)}
                >
                  <Copy size={14} />
                </button>
              )}
            </div>
          </Field>
          <Field label="Email">
            <div className="relative">
              <input className="field pr-12" type="email" value={email} onChange={(e) => { setEmail(e.target.value); markDirty() }} placeholder="name@example.com" />
              {email && (
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                  onClick={() => navigator.clipboard.writeText(email)}
                >
                  <Copy size={14} />
                </button>
              )}
            </div>
          </Field>
          <Field label="Сайт">
            <input className="field" value={url} onChange={(e) => { setUrl(e.target.value); markDirty() }} placeholder="https://example.com" />
            {url && !/^https?:\/\//.test(url) && (
              <span className="mt-1 block text-[11px] text-amber-300/80">Ссылка без https:// — откроется в браузере как есть</span>
            )}
          </Field>
        </div>

        <div className="min-w-0 space-y-4">
          <Field label="Пароль" hint={st.label ? `надёжность: ${st.label}` : undefined}>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                className="field mono pr-24"
                value={password}
                onChange={(e) => { setPassword(e.target.value); markDirty() }}
                placeholder="••••••••••••"
              />
              <div className="absolute right-2 top-1/2 flex -translate-y-1/2 gap-0.5">
                <button type="button" title="Показать" className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:text-white" onClick={() => setShowPw(!showPw)}>
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button type="button" title="Сгенерировать пароль" className="grid h-7 w-7 place-items-center rounded-md text-vault-300 hover:bg-vault-500/20" onClick={() => { genNewPw(); markDirty(); setShowGen(true) }}>
                  <Dices size={15} />
                </button>
              </div>
            </div>
            <div className="mt-2">
              <StrengthBar score={st.score} />
            </div>
          </Field>
          <Field label="API-ключ" hint="токен доступа">
            <div className="relative">
              <input
                type={showApi ? 'text' : 'password'}
                className="field mono pr-12"
                value={apiKey}
                onChange={(e) => { setApiKey(e.target.value); markDirty() }}
                placeholder="sk-… / ghp_…"
              />
              <button
                type="button"
                title={showApi ? 'Скрыть' : 'Показать'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                onClick={() => setShowApi(!showApi)}
              >
                {showApi ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          <Field label="TOTP-секрет (опционально)" hint="Base32, как в 2FA">
            <input className="field mono" value={totpSecret} onChange={(e) => { setTotpSecret(e.target.value); markDirty() }} placeholder="JBSWY3DPEHPK3PXP" />
          </Field>
        </div>

        {/* теги */}
        <div className="sm:col-span-2">
          <Field label="Теги">
            <div className="relative">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.04] px-2 py-2">
                {tags.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 rounded-full bg-vault-500/20 px-2.5 py-1 text-xs font-medium text-vault-300">
                    #{t}
                    <button onClick={() => setTags(tags.filter((x) => x !== t))} className="hover:text-white"><X size={12} /></button>
                  </span>
                ))}
                <input
                  className="min-w-[120px] flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-slate-600"
                  value={tagInput}
                  placeholder={tags.length ? '' : 'Введите тег и нажмите Enter'}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }}
                  onBlur={addTag}
                />
                <button
                  type="button"
                  onClick={() => setTagListOpen((o) => !o)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    tagListOpen ? 'border-vault-500/50 bg-vault-500/15 text-vault-200' : 'border-white/10 bg-white/[.03] text-slate-400 hover:text-white'
                  }`}
                >
                  <Tag size={13} /> Тег
                </button>
              </div>

              {/* выпадающий список существующих тегов */}
              <AnimatePresence>
                {tagListOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="glass-strong absolute left-0 top-full z-40 mt-2 w-full overflow-hidden rounded-xl p-1.5 shadow-soft"
                  >
                    {availableTags.length === 0 && (
                      <div className="px-3 py-2.5 text-xs text-slate-500">
                        {existingTags.length === 0 ? 'Тегов пока нет — добавьте первый выше' : 'Все существующие теги уже добавлены'}
                      </div>
                    )}
                    <div className="max-h-44 overflow-y-auto">
                      {availableTags.map(([t, count]) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => addTagFromList(t)}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] text-slate-300 transition-colors hover:bg-white/[.07] hover:text-white"
                        >
                          <span className="truncate">#{t}</span>
                          <span className="ml-2 shrink-0 text-[11px] text-slate-500">{count}</span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {tagListOpen && (
                <div className="fixed inset-0 z-30" onClick={() => setTagListOpen(false)} />
              )}
            </div>
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="Заметки">
            <textarea
              className="field min-h-[84px] resize-y"
              value={notes}
              onChange={(e) => { setNotes(e.target.value); markDirty() }}
              placeholder="Любая дополнительная информация…"
            />
          </Field>
        </div>

        {/* кастомные поля */}
        <div className="sm:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Дополнительные поля</span>
            <div className="flex gap-1">
              {(['text', 'password', 'otp'] as const).map((t) => (
                <button key={t} type="button" onClick={() => addField(t)} className="rounded-lg border border-white/10 bg-white/[.04] px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-white">
                  + {t === 'text' ? 'Текст' : t === 'password' ? 'Пароль' : 'Код'}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            {fields.map((f) => (
              <div key={f.id} className="flex items-center gap-2">
                <input
                  className="field w-36 shrink-0"
                  placeholder="Метка (Пин-код, Банк…)"
                  value={f.label}
                  onChange={(e) => setFields(fields.map((x) => (x.id === f.id ? { ...x, label: e.target.value } : x)))}
                />
                <input
                  type={f.type === 'password' ? 'password' : 'text'}
                  className="field mono min-w-0 flex-1"
                  placeholder={f.type === 'otp' ? 'код' : 'значение'}
                  value={f.value}
                  onChange={(e) => setFields(fields.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x)))}
                />
                <IconButton className="shrink-0" title="Удалить поле" onClick={() => setFields(fields.filter((x) => x.id !== f.id))}>
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* футер */}
      <div className="flex items-center justify-between gap-3 border-t border-white/[.08] px-6 py-4">
        {isEdit && initial ? (
          <Button variant="ghost" className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200" onClick={async () => { await trashItem(initial.id); onClose() }}>
            <Trash2 size={15} /> Удалить
          </Button>
        ) : <span />}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={requestClose}>Отмена</Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <Save size={15} className="animate-pulse" /> : <Save size={15} />}
            {isEdit ? 'Сохранить' : 'Добавить'}
          </Button>
        </div>
      </div>

      {/* подтверждение закрытия с несохранёнными изменениями */}
      <AnimatePresence>
        {confirmClose && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-4"
            onClick={() => setConfirmClose(false)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong w-full max-w-sm rounded-2xl p-6 shadow-soft"
            >
              <div className="mb-2 flex items-center gap-2 text-amber-300">
                <AlertTriangle size={16} />
                <span className="text-base font-bold text-slate-100">Есть несохранённые изменения</span>
              </div>
              <p className="text-sm text-slate-400">Вы действительно хотите закрыть форму? Изменения будут потеряны.</p>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirmClose(false)}>Продолжить редактирование</Button>
                <Button variant="soft" onClick={() => setConfirmClose(false)}>Остаться</Button>
                <Button variant="danger" className="border border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/30 hover:text-white" onClick={onClose}>Не сохранять</Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* инлайн генератор */}
      <AnimatePresence>
        {showGen && <InlineGenerator onUse={(v) => { setPassword(v); setShowGen(false); markDirty() }} onClose={() => setShowGen(false)} />}
      </AnimatePresence>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Инлайн-генератор (внутри формы)                                     */
/* ------------------------------------------------------------------ */
function InlineGenerator({ onUse, onClose }: { onUse: (p: string) => void; onClose: () => void }) {
  const [len, setLen] = useState(18)
  const [pw, setPw] = useState('')
  const [sets, setSets] = useState({ upper: true, lower: true, digits: true, symbols: true, excludeSimilar: false })

  useEffect(() => {
    setPw(generatePassword(18, sets))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const gen = (l: number, s = sets) => setPw(generatePassword(l, s))
  const changeLen = (l: number) => { setLen(l); gen(l) }
  const toggleSet = (k: keyof typeof sets) => {
    const next = { ...sets, [k]: !sets[k] }
    if (!next.upper && !next.lower && !next.digits && !next.symbols) return
    setSets(next)
    gen(len, next)
  }

  const allOff = !sets.upper && !sets.lower && !sets.digits && !sets.symbols

  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.96 }}
      className="absolute bottom-20 left-1/2 z-[55] w-[92%] max-w-md -translate-x-1/2"
    >
      <div className="glass-strong rounded-2xl p-5 shadow-soft">
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <KeyRound size={15} className="text-vault-300" /> Генератор пароля
          </span>
          <IconButton onClick={onClose}><X size={15} /></IconButton>
        </div>
        <div className="mono flex h-11 items-center justify-between rounded-xl border border-white/10 bg-white/[.04] px-3 text-sm text-slate-100">
          <span className="flex-1 select-all overflow-hidden whitespace-nowrap">{pw}</span>
          <div className="flex gap-1">
            <IconButton title="Обновить" onClick={() => gen(len)} className="h-7 w-7"><RefreshCw size={14} /></IconButton>
          </div>
        </div>
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-16 shrink-0 text-xs text-slate-400">Длина</span>
            <input type="range" min={8} max={64} value={len} onChange={(e) => changeLen(Number(e.target.value))} className="flex-1 accent-vault-500" />
            <span className="mono w-8 text-right text-xs text-slate-300">{len}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              ['upper', 'A–Z'],
              ['lower', 'a–z'],
              ['digits', '0–9'],
              ['symbols', '!@#$…'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => toggleSet(k)}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-all ${
                  sets[k] ? 'border-vault-500/50 bg-vault-500/15 text-vault-200' : 'border-white/10 bg-white/[.03] text-slate-500'
                }`}
              >
                <span className={`h-3 w-3 rounded border ${sets[k] ? 'border-vault-300 bg-vault-400' : 'border-slate-500'}`} />
                {label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <input type="checkbox" className="h-3.5 w-3.5 accent-vault-500" checked={sets.excludeSimilar} onChange={() => toggleSet('excludeSimilar')} />
            Исключить похожие символы (0/O, 1/l)
          </label>
          {allOff && <div className="text-xs text-rose-400">Выберите хотя бы один набор символов</div>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" className="text-xs" onClick={onClose}>Отмена</Button>
          <Button variant="soft" className="text-xs" onClick={() => onUse(pw)}>
            <Check size={14} /> Использовать
          </Button>
        </div>
      </div>
    </motion.div>
  )
}
