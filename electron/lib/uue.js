// UUEncode/UUDecode, byte-for-byte совместимый с Indy TIdEncoderUUE / TIdDecoderUUE
// (тот же алгоритм, что в исходном Delphi Helper и в проекте helper-go/internal/uue/uue.go).
//
// Таблица кодирования (64 символа), где '`' (backtick) = 0:
//   `!"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\]^_
//
// ВАЖНО: кодирование работает с сырыми байтами. Пароли в MySQL хранились как
// CP1251-байты, поэтому после Decode байты нужно интерпретировать как CP1251.
const codeTable = '`!"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_'
const fillChar = '`'

const decodeTable = new Uint8Array(256).fill(0xff)
for (let i = 0; i < codeTable.length; i++) decodeTable[codeTable.charCodeAt(i)] = i
// старые UU-энкодеры используют пробел вместо backtick
decodeTable[32] = decodeTable[fillChar.charCodeAt(0)]

function splitLines(s) {
  return s.replace(/\r\n/g, '\n').split('\n')
}

// encode3to4: 3 входных байта -> 4 символа таблицы
function encode3to4(inBytes, out) {
  const n = inBytes.length
  let pos = 0
  for (; pos + 3 <= n; pos += 3) {
    const o0 = inBytes[pos]
    const o1 = inBytes[pos + 1]
    const o2 = inBytes[pos + 2]
    out.push(codeTable[(o0 >> 2) & 63])
    out.push(codeTable[(((o0 & 3) << 4) | ((o1 >> 4) & 15)) & 63])
    out.push(codeTable[(((o1 & 15) << 2) | ((o2 >> 6) & 3)) & 63])
    out.push(codeTable[o2 & 63])
  }
  switch (n - pos) {
    case 1: {
      const o0 = inBytes[pos]
      out.push(codeTable[(o0 >> 2) & 63])
      out.push(codeTable[((o0 & 3) << 4) & 63])
      out.push(fillChar)
      out.push(fillChar)
      break
    }
    case 2: {
      const o0 = inBytes[pos]
      const o1 = inBytes[pos + 1]
      out.push(codeTable[(o0 >> 2) & 63])
      out.push(codeTable[(((o0 & 3) << 4) | ((o1 >> 4) & 15)) & 63])
      out.push(codeTable[((o1 & 15) << 2) & 63])
      out.push(fillChar)
      break
    }
  }
}

// decode4to3: группы по 4 символа -> 3 байта
function decode4to3(buf) {
  const n = Math.floor(buf.length / 4) * 4
  const out = []
  for (let i = 0; i + 4 <= n; i += 4) {
    const c0 = decodeTable[buf[i]]
    const c1 = decodeTable[buf[i + 1]]
    const c2 = decodeTable[buf[i + 2]]
    const c3 = decodeTable[buf[i + 3]]
    out.push(((c0 & 63) << 2) | ((c1 >> 4) & 3))
    out.push(((c1 & 15) << 4) | ((c2 >> 2) & 15))
    out.push(((c2 & 3) << 6) | (c3 & 63))
  }
  return out
}

// Encode возвращает Indy-совместимую UUE-строку.
function encode(data) {
  if (!data || data.length === 0) return ''
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data)
  const chunks = []
  let pos = 0
  let remaining = bytes.length
  let first = true
  while (remaining > 0) {
    let chunk = remaining
    if (chunk > codeTable.length - 1) chunk = codeTable.length - 1
    if (!first) chunks.push('\r\n')
    first = false
    const line = [codeTable[chunk]]
    encode3to4(bytes.slice(pos, pos + chunk), line)
    chunks.push(line.join(''))
    pos += chunk
    remaining -= chunk
  }
  return chunks.join('')
}

// LooksEncoded проверяет, что строка похожа на валидный UUE (жёсткая форма строки).
function looksEncoded(s) {
  if (!s) return false
  let lines = 0
  for (const line of splitLines(s)) {
    if (line === '') continue
    if (line.startsWith('begin') || line.startsWith('end')) {
      lines++
      continue
    }
    const n = decodeTable[line.charCodeAt(0)]
    if (n === 0xff) return false
    if (n === 0) return false
    if (line.length - 1 !== 4 * Math.ceil(n / 3)) return false
    lines++
  }
  return lines > 0
}

// Decode декодирует Indy-совместимую UUE-строку в Buffer сырых байтов.
// Возвращает Buffer или null, если декодировать нечего.
function decode(s) {
  if (!s) return null
  const out = []
  for (const line of splitLines(s)) {
    if (line === '') continue
    if (line.startsWith('begin') || line.startsWith('end')) continue
    const dLen = decodeTable[line.charCodeAt(0)]
    if (dLen === 0xff) continue
    const body = line.slice(1)
    const groups = Math.floor((body.length + 3) / 4)
    const buf = new Array(groups * 4).fill(32)
    for (let i = 0; i < body.length; i++) buf[i] = body.charCodeAt(i)
    const dec = decode4to3(buf)
    out.push(...dec.slice(0, dLen))
  }
  return out.length > 0 ? Buffer.from(out) : null
}

module.exports = { encode, decode, looksEncoded, codeTable }
