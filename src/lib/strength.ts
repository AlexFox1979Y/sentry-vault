// Оценка надёжности пароля (упрощённый zxcvbn-подход + оценка энтропии).

export interface StrengthResult {
  score: 0 | 1 | 2 | 3 | 4
  label: string
  entropy: number
  hints: string[]
}

const POOLS = [
  /[a-z]/,
  /[A-Z]/,
  /[0-9]/,
  /[^a-zA-Z0-9]/,
]

export function estimateEntropy(pw: string): number {
  if (!pw) return 0
  let pool = 0
  for (const re of POOLS) if (re.test(pw)) pool += re === POOLS[0] ? 26 : re === POOLS[1] ? 26 : re === POOLS[2] ? 10 : 33
  // учёт повторов/последовательностей лёгким штрафом
  let repeats = 0
  for (let i = 0; i < pw.length - 1; i++) if (pw[i] === pw[i + 1]) repeats++
  const base = pw.length * Math.log2(Math.max(1, pool))
  return Math.max(0, base - repeats * 2.5)
}

export function strength(pw: string): StrengthResult {
  if (!pw) return { score: 0, label: '', entropy: 0, hints: [] }
  const entropy = estimateEntropy(pw)
  const hints: string[] = []
  if (pw.length < 8) hints.push('Короче 8 символов')
  if (pw.length < 12) hints.push('Рекомендуется 12+ символов')
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) hints.push('Добавьте буквы разного регистра')
  if (!/[0-9]/.test(pw)) hints.push('Добавьте цифры')
  if (!/[^a-zA-Z0-9]/.test(pw)) hints.push('Добавьте спецсимволы')
  if (/(.)\1{2,}/.test(pw)) hints.push('Избегайте повторяющихся символов')

  let score: 0 | 1 | 2 | 3 | 4 = 0
  if (entropy >= 90) score = 4
  else if (entropy >= 65) score = 3
  else if (entropy >= 40) score = 2
  else if (entropy >= 20) score = 1

  const labels = ['', 'Слабый', 'Средний', 'Хороший', 'Отличный']
  return { score, label: labels[score], entropy, hints }
}

export const strengthColor = (s: number) => ['', 'strength-1', 'strength-2', 'strength-3', 'strength-4'][s]
