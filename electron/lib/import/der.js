// Минимальный разбор DER/ASN.1.
//
// Нужен только для двух мест, где браузеры хранят пароли:
//   • Firefox — key4.db (metadata.item2, nssPrivate.a11) и logins.json;
//   • Chromium — пароли (v10) не DER, но CryptoAPI-обёртки тоже встречаются.
// Поддерживаются контейнеры (SEQUENCE/SET), OCTET STRING, INTEGER, OID, NULL,
// BIT STRING и контекстные теги. Полноценный ASN.1 здесь не нужен.

// Разобрать один элемент, начиная с offset. Возвращает узел и позицию конца.
function read(buf, offset = 0) {
  let pos = offset
  if (pos + 2 > buf.length) throw new Error('DER: обрезанные данные')
  const tag = buf[pos++]
  let len = buf[pos++]
  if (len & 0x80) {
    const n = len & 0x7f
    if (n === 0 || n > 4) throw new Error('DER: неподдерживаемая длина')
    len = 0
    for (let i = 0; i < n; i++) {
      if (pos >= buf.length) throw new Error('DER: обрезанная длина')
      len = len * 256 + buf[pos++]
    }
  }
  const start = pos
  const end = start + len
  if (end > buf.length) throw new Error('DER: длина выходит за буфер')

  const node = { tag, start, end, children: null, value: null }
  // бит 0x20 — составной (constructed) элемент
  if (tag & 0x20) {
    node.children = []
    let p = start
    while (p < end) {
      const child = read(buf, p)
      node.children.push(child)
      p = child.end
    }
  } else {
    // BIT STRING начинается с байта «число неиспользуемых бит»
    node.value = tag === 0x03 ? buf.subarray(start + 1, end) : buf.subarray(start, end)
  }
  return node
}

// Значение INTEGER (беззнаковое, длины хватает для счётчиков PBE)
function integer(node) {
  if (!node || !node.value) throw new Error('DER: ожидался INTEGER')
  let v = 0
  for (const b of node.value) v = v * 256 + b
  return v
}

// OID в виде hex-строки (так удобно сравнивать с константами)
function oid(node) {
  if (!node || !node.value) throw new Error('DER: ожидался OID')
  return Buffer.from(node.value).toString('hex')
}

module.exports = { read, integer, oid }