// Быстрый smoke-тест UUE: round-trip + проверка на реальном значении из БД.
const uue = require('../electron/lib/uue')

let fails = 0
function check(cond, label) {
  if (cond) console.log('  ok:', label)
  else { console.log('  FAIL:', label); fails++ }
}

// round-trip на разных длинах
const samples = [
  'a', 'ab', 'abc', 'abcd', 'hello, world', 'Мир, товарищ!',
  'FuckoFF123@', 'Lera2012@', '727/55-789@Q', 'Gjkbnehf450',
  '\x00\x01\x02\xfd\xfe\xff',
]
for (const s of samples) {
  const enc = uue.encode(Buffer.from(s, 'utf8'))
  const dec = uue.decode(enc).toString('utf8')
  check(dec === s, `round-trip ${JSON.stringify(s)}`)
}

// реальный зашифрованный пароль из infobase.ResPass (id=1 -> "FuckoFF123@")
const real = '+1G5C:V]&1C$R,T``'
const realBytes = uue.decode(real)
const realPlain = new TextDecoder('windows-1251').decode(realBytes)
check(realPlain === 'FuckoFF123@', `real id=1 decode -> ${JSON.stringify(realPlain)}`)

// looksEncoded
check(uue.looksEncoded(real) === true, 'looksEncoded(real) = true')
check(uue.looksEncoded('SNMP') === false, "looksEncoded('SNMP') = false")

console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAILURES`)
process.exit(fails === 0 ? 0 : 1)
