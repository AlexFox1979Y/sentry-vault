const v = require('../electron/lib/vault.js')

;(async () => {
  const checks = {}
  // 1. инициализация
  const rec = await v.initialize('MasterPass123!')
  checks.meta = !!rec.salt && !!rec.verifier && !!rec.params

  // 2. верный пароль
  const ok = await v.unlock('MasterPass123!', rec)
  checks.unlockOk = ok

  // 3. неверный пароль
  await v.lock()
  const bad = await v.unlock('wrong-password', rec)
  checks.unlockBad = bad === false

  // 4. round-trip шифрования
  await v.unlock('MasterPass123!', rec)
  const enc = v.encrypt('hunter2-secret', 'sv-item\x00abc')
  const dec = v.decrypt(enc, 'sv-item\x00abc')
  checks.roundtrip = dec === 'hunter2-secret'
  checks.envelope = !!(enc.iv && enc.ct && enc.tag)

  // 5. защита AAD: подмена id должна ломать расшифровку
  let tampered = false
  try { v.decrypt(enc, 'sv-item\x00other') } catch { tampered = true }
  checks.aadGuard = tampered

  // 6. после lock() шифрование запрещено
  v.lock()
  let lockedThrows = false
  try { v.encrypt('x') } catch { lockedThrows = true }
  checks.lockedThrows = lockedThrows
  checks.saltCleared = v.saltHex() === null

  const pass = Object.values(checks).every(Boolean)
  console.log('RESULT', pass ? 'PASS' : 'FAIL')
  console.log(JSON.stringify(checks, null, 2))
  process.exit(pass ? 0 : 1)
})().catch((e) => { console.error(e); process.exit(1) })
