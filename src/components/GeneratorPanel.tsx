import React, { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Copy, Check, RefreshCw, Dices, KeyRound, ShieldCheck } from 'lucide-react'
import { Button, Modal, ModalHeader, Segmented } from '@/components/ui'
import { useActions } from '@/store/store'
import { generatePassword, generatePassphrase } from '@/lib/generator'
import { estimateEntropy } from '@/lib/strength'

export function GeneratorPanel({ onClose }: { onClose: () => void }) {
  const { state, copyToClipboard } = useActions()
  const [mode, setMode] = useState<'password' | 'passphrase'>('password')
  const [len, setLen] = useState(20)
  const [sets, setSets] = useState({ upper: true, lower: true, digits: true, symbols: true, excludeSimilar: false })
  const [words, setWords] = useState(4)
  const [separator, setSeparator] = useState('-')
  const [capitalize, setCapitalize] = useState(true)
  const [withDigit, setWithDigit] = useState(true)
  const [withSymbol, setWithSymbol] = useState(true)
  const [value, setValue] = useState('')
  const [copied, setCopied] = useState(false)

  const regen = (m = mode, l = len, s = sets) => {
    if (m === 'passphrase') {
      setValue(generatePassphrase({ words, separator, capitalize, digit: withDigit, symbol: withSymbol }))
    } else {
      setValue(generatePassword(l, s))
    }
  }

  useEffect(() => {
    regen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const entropy = useMemo(() => estimateEntropy(value), [value])
  const allOff = !sets.upper && !sets.lower && !sets.digits && !sets.symbols

  async function copy() {
    await copyToClipboard(value, 'Пароль')
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  return (
    <Modal open onClose={onClose} width="max-w-lg">
      <ModalHeader title="Генератор паролей" subtitle={`Энтропия: ~${entropy} бит — ${entropy >= 80 ? 'отличная надёжность' : 'надёжно'}`} onClose={onClose} />

      <div className="p-6">
        <Segmented
          value={mode}
          onChange={(m) => { setMode(m); regen(m) }}
          options={[
            { value: 'password', label: 'Пароль' },
            { value: 'passphrase', label: 'Passphrase' },
          ]}
          className="mb-5 w-full"
        />

        {/* превью */}
        <div className="flex items-center gap-2 rounded-2xl border border-vault-500/25 bg-vault-500/[.06] p-4">
          <KeyRound size={20} className="shrink-0 text-vault-300" />
          <span className="mono select-all flex-1 break-all text-lg font-medium text-slate-100">{value}</span>
          <div className="flex shrink-0 gap-1">
            <button
              onClick={() => regen()}
              title="Сгенерировать заново"
              className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[.04] text-slate-300 transition-all hover:rotate-180 hover:text-white"
              style={{ transitionDuration: '400ms' }}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck size={14} className="text-emerald-400" />
            Криптостойкий ГПСЧ
          </div>
          <Button className="px-6" onClick={copy} variant={copied ? 'soft' : 'primary'}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Скопировано' : 'Копировать'}
          </Button>
        </div>

        {/* настройки */}
        <div className="mt-6 space-y-4 border-t border-white/[.07] pt-5">
          {mode === 'password' ? (
            <>
              <div className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs text-slate-400">Длина</span>
                <input type="range" min={8} max={64} value={len} onChange={(e) => { const l = Number(e.target.value); setLen(l); regen('password', l) }} className="flex-1 accent-vault-500" />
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
                    onClick={() => {
                      const next = { ...sets, [k]: !sets[k] }
                      if (!next.upper && !next.lower && !next.digits && !next.symbols) return
                      setSets(next)
                      regen('password', len, next)
                    }}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-all ${
                      sets[k] ? 'border-vault-500/50 bg-vault-500/15 text-vault-200' : 'border-white/10 bg-white/[.03] text-slate-500'
                    }`}
                  >
                    <span className={`h-3 w-3 rounded border ${sets[k] ? 'border-vault-300 bg-vault-400' : 'border-slate-500'}`} />
                    {label}
                  </button>
                ))}
              </div>
              {allOff && <div className="text-xs text-rose-400">Выберите хотя бы один набор символов</div>}
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" className="h-3.5 w-3.5 accent-vault-500" checked={sets.excludeSimilar} onChange={() => { const next = { ...sets, excludeSimilar: !sets.excludeSimilar }; setSets(next); regen('password', len, next) }} />
                Исключить похожие символы (0/O, 1/l)
              </label>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs text-slate-400">Слов</span>
                <input type="range" min={3} max={12} value={words} onChange={(e) => { const w = Number(e.target.value); setWords(w); regen('passphrase') }} className="flex-1 accent-vault-500" />
                <span className="mono w-8 text-right text-xs text-slate-300">{words}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex items-center gap-2 text-slate-400">
                  <input type="text" value={separator} onChange={(e) => { setSeparator(e.target.value); regen('passphrase') }} maxLength={2} className="field h-8 w-10 text-center text-xs" />
                  Разделитель
                </label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-slate-400"><input type="checkbox" className="h-3.5 w-3.5 accent-vault-500" checked={capitalize} onChange={(e) => { setCapitalize(e.target.checked); regen('passphrase') }} /> Заглавные</label>
                  <label className="flex items-center gap-1.5 text-slate-400"><input type="checkbox" className="h-3.5 w-3.5 accent-vault-500" checked={withDigit} onChange={(e) => { setWithDigit(e.target.checked); regen('passphrase') }} /> Цифра</label>
                  <label className="flex items-center gap-1.5 text-slate-400"><input type="checkbox" className="h-3.5 w-3.5 accent-vault-500" checked={withSymbol} onChange={(e) => { setWithSymbol(e.target.checked); regen('passphrase') }} /> Символ</label>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
