// UI-тест: прогон по всем кнопкам с ловлей ошибок + скриншоты фаз.
// Запуск из main.cjs (SV_UITEST=1). Профиль изолирован (SV_USERDATA → копия).
//
// Каждая фаза сохраняется в SV_SHOTDIR (по умолчанию tmpdir) через dev:screenshot.
const DRIVER = `(async () => {
  const R = { errors: [], consoleErrors: [], steps: [], inventory: {}, shots: [] }
  const _ce = console.error.bind(console)
  console.error = (...a) => { R.consoleErrors.push(a.map(String).join(' ')); _ce(...a) }
  window.addEventListener('error', (e) => R.errors.push({ msg: String(e.message), file: e.filename, line: e.lineno }))
  window.addEventListener('unhandledrejection', (e) => R.errors.push({ msg: 'rejection: ' + String(e.reason && (e.reason.message || e.reason)) }))

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const q = (s) => document.querySelector(s)
  const qa = (s) => Array.from(document.querySelectorAll(s))
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase()

  // --- поиск кнопок ---
  const btnExact = (t) => qa('button').find((b) => norm(b.textContent) === norm(t))
  const btnHas = (t) => qa('button').find((b) => norm(b.textContent).includes(norm(t)))
  const btnTitle = (t) => qa('button').find((b) => norm(b.getAttribute('title')).includes(norm(t)))
  const btnLoose = (t) => btnExact(t) || btnHas(t) || btnTitle(t)

  function log(action, target, ok, extra) {
    R.steps.push({ action, target, ok: !!ok, extra })
    if (!ok) R.errors.push({ msg: 'UI: не найдено → ' + target + (extra ? ' (' + extra + ')' : '') })
  }
  function setInput(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  async function waitFor(fn, timeout) {
    const t0 = Date.now()
    while (Date.now() - t0 < timeout) { try { if (fn()) return true } catch {} await sleep(120) }
    return false
  }
  async function shot(name) {
    try { await window.sv.screenshot(name); R.shots.push(name) } catch {}
  }
  function snapshot(name) {
    R.inventory[name] = qa('button').map((b) => norm(b.textContent)).filter(Boolean).slice(0, 60)
  }

  // ============ ФАЗА 1: экран блокировки ============
  await sleep(600)
  await shot('01-locked')
  const lockedVisible = await waitFor(() => btnExact('Разблокировать'), 8000)
  log('check', 'экран блокировки', lockedVisible)

  if (lockedVisible) {
    // глаз — ищем кнопку-глаз ВНУТРИ карточки блокировки (не title bar):
    // она единственная кнопка без текста, сидящая внутри .glass-strong
    const card = q('.glass-strong')
    const eye = card ? qa('button').filter((b) => card.contains(b)).find((b) => norm(b.textContent) === '' && b.querySelector('svg')) : null
    if (eye) {
      const before = (q('input[type=password]') || q('input[type=text]'))?.type
      eye.click(); await sleep(200)
      const after = (q('input[type=text]') || q('input[type=password]'))?.type
      log('click', 'глаз пароля', true, 'type ' + before + ' -> ' + after)
      // вернуть обратно (скрыть)
      eye.click(); await sleep(150)
    } else log('click', 'глаз пароля', false, 'не найден в карточке')

    // пустой ввод → ошибка
    const b0 = btnExact('Разблокировать'); if (b0) b0.click()
    await waitFor(() => norm(document.body.textContent).includes('введите мастер-пароль'), 3000)
    const errEmpty = norm(document.body.textContent).includes('введите мастер-пароль')
    log('click', 'Разблокировать (пусто)', errEmpty, errEmpty ? 'ошибка показана' : 'ошибка НЕ показана')
    await sleep(500)
    await shot('02-empty-error')

    // неверный пароль → ошибка (перечитываем input заново, React перемонтирует)
    let inp = q('input[type=password]') || q('input[type=text]')
    if (inp) setInput(inp, 'neverny-parol')
    const b1 = btnExact('Разблокировать'); if (b1) b1.click()
    await waitFor(() => norm(document.body.textContent).includes('неверный мастер-пароль'), 6000)
    const errWrong = norm(document.body.textContent).includes('неверный мастер-пароль')
    log('click', 'Разблокировать (неверный)', errWrong, errWrong ? 'ошибка показана' : 'ошибка НЕ показана')
    await sleep(500)
    await shot('03-wrong-error')

    // верный пароль
    inp = q('input[type=password]') || q('input[type=text]')
    if (inp) setInput(inp, window.__SV_MASTER__)
    const b2 = btnExact('Разблокировать'); if (b2) b2.click()
    const unlocked = await waitFor(() => !btnExact('Разблокировать'), 12000)
    log('click', 'Разблокировать (верный)', unlocked, unlocked ? 'vault открыт' : 'НЕ разблокировалось')
    await sleep(400)
    await shot('04-vault')
  }

  const inVault = !btnExact('Разблокировать') && qa('button').length > 10
  log('check', 'vault загружен', inVault, 'кнопок: ' + qa('button').length)

  if (inVault) {
    snapshot('vault')

    // выбрать запись (строка списка с классом group)
    const row = qa('button').find((b) => (b.className || '').toString().includes('group') && norm(b.textContent).length > 2)
    if (row) { row.click(); await sleep(500); log('click', 'запись в списке', true) }
    else log('click', 'запись в списке', false)

    // --- Добавить → форма ---
    const add = btnLoose('Добавить')
    if (add) { add.click(); await sleep(500); log('click', 'Добавить', true) } else log('click', 'Добавить', false)
    await shot('05-form-create')

    // глаз пароля в форме (внутри .glass-strong)
    const formCard = q('.glass-strong')
    const formEye = formCard ? qa('button').filter((b) => formCard.contains(b)).find((b) => norm(b.getAttribute('title')).includes('показать')) : null
    if (formEye) { formEye.click(); await sleep(200); log('click', 'глаз в форме', true) } else log('click', 'глаз в форме', false)

    // генератор пароля
    const gen = btnTitle('Сгенерировать')
    if (gen) { gen.click(); await sleep(450); log('click', 'генератор пароля', true); await shot('06-generator') }
    else log('click', 'генератор пароля', false)
    // закрыть генератор
    const closeGen = btnTitle('Закрыть')
    if (closeGen) { closeGen.click(); await sleep(250) }

    // закрыть форму создания
    const closeForm = btnLoose('Не сохранять') || btnLoose('Отмена') || btnLoose('Закрыть')
    if (closeForm) { closeForm.click(); await sleep(400); log('click', 'закрыть форму', true) }
    else log('click', 'закрыть форму', false)

    // --- меню записи (Ещё / три точки) ---
    const more = btnTitle('Ещё') || btnTitle('Действия')
    if (more) { more.click(); await sleep(300); log('click', 'Ещё (меню)', true); await shot('07-menu') }
    else log('click', 'Ещё (меню)', false)
    const dup = btnLoose('Дублировать')
    if (dup) { dup.click(); await sleep(500); log('click', 'Дублировать', true) } else log('click', 'Дублировать', false)
    // закрыть дубликат (если открылась карточка — просто клик по списку)
    const row2 = qa('button').find((b) => (b.className || '').toString().includes('group') && norm(b.textContent).length > 2)
    if (row2) { row2.click(); await sleep(300) }

    // история пароля
    const more2 = btnTitle('Ещё') || btnTitle('Действия')
    if (more2) { more2.click(); await sleep(300) }
    const hist = btnLoose('История пароля')
    if (hist) { hist.click(); await sleep(400); log('click', 'История пароля', true); await shot('08-history') } else log('click', 'История пароля', false)

    // избранное (звёздочка в карточке)
    const fav = btnTitle('В избранное') || btnTitle('Избранное')
    if (fav) { fav.click(); await sleep(300); log('click', 'избранное', true) } else log('click', 'избранное', false)

    // Изменить
    const edit = btnLoose('Изменить')
    if (edit) { edit.click(); await sleep(500); log('click', 'Изменить', true); await shot('09-edit') } else log('click', 'Изменить', false)
    const c2 = btnLoose('Не сохранять') || btnLoose('Отмена') || btnLoose('Закрыть')
    if (c2) { c2.click(); await sleep(400); log('click', 'закрыть редактирование', true) } else log('click', 'закрыть редактирование', false)

    // --- сайдбар: фильтры, теги, сортировка, поиск ---
    await (btnLoose('Все теги') || btnLoose('Все'))?.click(); await sleep(250)
    await btnLoose('Избранное')?.click(); await sleep(250)
    await (btnLoose('Все теги') || btnLoose('Все'))?.click(); await sleep(250)
    await btnLoose('Имя')?.click(); await sleep(250)
    await btnLoose('Недавние')?.click(); await sleep(250)
    const sInput = q('input[placeholder*="Поиск"]')
    if (sInput) { setInput(sInput, 'mail'); await sleep(350); setInput(sInput, ''); await sleep(250); log('input', 'поиск', true) }
    else log('input', 'поиск', false)
    log('click', 'фильтры/сортировка/поиск', true)

    // --- корзина ---
    const trashBtn = btnTitle('Корзина') || btnLoose('Корзина')
    if (trashBtn) { trashBtn.click(); await sleep(500); log('click', 'Корзина', true); await shot('10-trash') } else log('click', 'Корзина', false)
    snapshot('trash')
    // вернуться из корзины
    const back = btnLoose('Закрыть') || btnLoose('Назад') || btnTitle('Закрыть')
    if (back) { back.click(); await sleep(400); log('click', 'выйти из корзины', true) } else log('click', 'выйти из корзины', false)

    // --- настройки ---
    const settingsBtn = btnTitle('Настройки') || btnLoose('Настройки')
    if (settingsBtn) { settingsBtn.click(); await sleep(600); log('click', 'Настройки', true); await shot('11-settings') } else log('click', 'Настройки', false)
    snapshot('settings')
  }

  // ============ ФАЗА 2: настройки ============
  const inSettings = await waitFor(() => btnLoose('Светлая') || btnLoose('Тёмная') || btnLoose('Системная'), 4000)
  log('check', 'настройки открыты', inSettings)
  if (inSettings) {
    await btnLoose('Тёмная')?.click(); await sleep(250); await shot('12-theme-dark')
    await btnLoose('Светлая')?.click(); await sleep(250); await shot('13-theme-light')
    await btnLoose('Системная')?.click(); await sleep(250)
    await btnLoose('Светлая')?.click(); await sleep(250)
    log('click', 'темы', true)

    const sw = qa('button').filter((b) => (b.getAttribute('style') || '').includes('linear-gradient'))
    for (let i = 0; i < Math.min(sw.length, 8); i++) { sw[i].click(); await sleep(120) }
    log('click', 'акцентные свотчи', sw.length > 0, sw.length + ' шт')

    const toggles = qa('button').filter((b) => b.getAttribute('role') === 'switch')
    for (const t of toggles) { t.click(); await sleep(180) }
    log('click', 'переключатели', true, toggles.length + ' шт')

    const test = btnLoose('Проверить')
    if (test) { test.click(); await sleep(1200); log('click', 'Проверить подключение', true) } else log('click', 'Проверить подключение', false)
  }

  // ============ ФАЗА 3: блокировка/разблокировка ============
  const lockBtn = btnTitle('Заблокировать (Ctrl+L)') || btnLoose('Заблокировать') || btnLoose('Блокировать')
  if (lockBtn) { lockBtn.click(); await sleep(600); log('click', 'Блокировать', true) } else log('click', 'Блокировать', false)
  const relocked = await waitFor(() => btnExact('Разблокировать'), 8000)
  log('check', 'повторная блокировка', relocked)
  if (relocked) {
    await shot('14-relocked')
    const inp = q('input[type=password]') || q('input[type=text]')
    if (inp) setInput(inp, window.__SV_MASTER__)
    const b = btnExact('Разблокировать'); if (b) b.click()
    const reUnlocked = await waitFor(() => !btnExact('Разблокировать'), 12000)
    log('click', 'повторная разблокировка', reUnlocked)
  }

  await sleep(300)
  await shot('15-final')
  snapshot('final')
  const uiMisses = R.errors.filter((e) => String(e.msg).startsWith('UI:')).length
  const runtimeErrors = R.errors.length - uiMisses
  R.summary = { steps: R.steps.length, uiMisses, runtimeErrors, consoleErrors: R.consoleErrors.length }
  return R
})()`

async function run({ getWindow, service, app, path }) {
  const fs = require('node:fs')
  const win = getWindow()
  const master = process.env.SV_MASTER || ''

  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve)
    else resolve()
  })
  await new Promise((r) => setTimeout(r, 1200))

  try {
    const report = await win.webContents.executeJavaScript(
      DRIVER.replace('window.__SV_MASTER__', JSON.stringify(master)),
      true,
    )
    const out = path.join(__dirname, '..', 'uitest-report.json')
    fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8')
    const s = report.summary || {}
    console.log('UITEST_DONE steps=' + s.steps + ' uiMisses=' + s.uiMisses + ' runtimeErrors=' + s.runtimeErrors + ' consoleErrors=' + s.consoleErrors)
    console.log('UITEST_REPORT_FILE=' + out)
  } catch (e) {
    console.error('UITEST_ERROR', e && e.message ? e.message : e)
  }
  app.exit(0)
}

module.exports = { run }
