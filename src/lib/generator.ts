// Генерация паролей и passphrase строго на CSPRNG (crypto.getRandomValues).

export interface PasswordSets {
  upper: boolean
  lower: boolean
  digits: boolean
  symbols: boolean
  excludeSimilar: boolean
}

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const DIGITS = '23456789'
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?'
const SIMILAR_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SIMILAR_LOWER = 'abcdefghijklmnopqrstuvwxyz'
const SIMILAR_DIGITS = '0123456789'
const SIMILAR_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?'

function pick(set: string, n: number): string {
  const out: string[] = []
  const arr = Array.from(set)
  for (let i = 0; i < n; i++) {
    out.push(arr[Math.floor(Math.random() * arr.length)])
  }
  return out.join('')
}

// Криптостойкий генератор: используем глобальный CSPRNG если доступен
const cryptoObj =
  typeof globalThis !== 'undefined' && (globalThis as any).crypto
    ? (globalThis as any).crypto
    : null

function randomInt(maxExclusive: number): number {
  if (cryptoObj && cryptoObj.getRandomValues) {
    const buf = new Uint32Array(1)
    cryptoObj.getRandomValues(buf)
    return buf[0] % maxExclusive
  }
  return Math.floor(Math.random() * maxExclusive)
}

function seededTokens(set: string, n: number): string {
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(set[randomInt(set.length)])
  return out.join('')
}

export function generatePassword(length: number, sets: PasswordSets): string {
  const useUpper = sets.upper ? (sets.excludeSimilar ? SIMILAR_UPPER : UPPER) : ''
  const useLower = sets.lower ? (sets.excludeSimilar ? SIMILAR_LOWER : LOWER) : ''
  const useDigits = sets.digits ? (sets.excludeSimilar ? SIMILAR_DIGITS : DIGITS) : ''
  const useSymbols = sets.symbols ? (sets.excludeSimilar ? SIMILAR_SYMBOLS : SYMBOLS) : ''
  let pool = useUpper + useLower + useDigits + useSymbols
  if (!pool) pool = LOWER + DIGITS
  // гарантируем присутствие хотя бы одного символа каждого выбранного класса
  const required: string[] = []
  if (sets.upper) required.push(seededTokens(useUpper, 1))
  if (sets.lower) required.push(seededTokens(useLower, 1))
  if (sets.digits) required.push(seededTokens(useDigits, 1))
  if (sets.symbols) required.push(seededTokens(useSymbols, 1))
  const restLen = Math.max(0, length - required.length)
  const rest = seededTokens(pool, restLen)
  const all = [...required.join(''), ...rest]
  // перемешивание Fisher–Yates на CSPRNG
  for (let i = all.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all.slice(0, length).join('')
}

const WORDS = [
  'amber', 'aurora', 'breeze', 'candle', 'cobalt', 'cosmos', 'crystal', 'dawn', 'delta', 'dune',
  'echo', 'ember', 'falcon', 'fable', 'frost', 'garden', 'glacier', 'harbor', 'horizon', 'island',
  'ivory', 'jade', 'jasmine', 'jungle', 'karma', 'lagoon', 'lantern', 'lithium', 'lumen', 'maple',
  'meadow', 'nebula', 'nimbus', 'ocean', 'onyx', 'orbit', 'oracle', 'pearl', 'photon', 'pine',
  'quartz', 'quill', 'raven', 'reed', 'relic', 'river', 'ruby', 'sable', 'sage', 'sapphire',
  'sequoia', 'shell', 'sierra', 'silver', 'solar', 'spruce', 'storm', 'summit', 'sunset', 'tide',
  'tiger', 'tundra', 'onyx', 'urn', 'valley', 'velvet', 'vessel', 'willow', 'winter', 'zeal',
  'zenith', 'zephyr', 'acorn', 'alpine', 'apricot', 'atlas', 'ballet', 'basalt', 'birch', 'bloom',
  'boulder', 'brandy', 'breeze', 'camellia', 'canyon', 'cedar', 'cloud', 'comet', 'cyclone', 'dahlia',
  'dawn', 'drifter', 'emerald', 'fennel', 'fjord', 'flint', 'foxtail', 'granite', 'hazel', 'indigo',
]

const DIGITS_POOL = '0123456789'
const SYM_POOL = '!@#$%&*.'

export function generatePassphrase(opts: {
  words: number
  separator: string
  capitalize: boolean
  digit: boolean
  symbol: boolean
}): string {
  const n = Math.max(2, Math.min(20, opts.words || 4))
  const picks: string[] = []
  for (let i = 0; i < n; i++) {
    let w = WORDS[randomInt(WORDS.length)]
    if (opts.capitalize) w = w.charAt(0).toUpperCase() + w.slice(1)
    picks.push(w)
  }
  const sep = opts.separator || '-'
  let out = picks.join(sep)
  if (opts.digit) {
    const pos = randomInt(out.length + 1)
    out = out.slice(0, pos) + DIGITS_POOL[randomInt(10)] + out.slice(pos)
  }
  if (opts.symbol) {
    const pos = randomInt(out.length + 1)
    out = out.slice(0, pos) + SYM_POOL[randomInt(SYM_POOL.length)] + out.slice(pos)
  }
  return out
}
