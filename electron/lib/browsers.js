// Установка браузерного расширения.
//
// Полностью «молча» поставить распакованное расширение нельзя: Chrome, Edge и
// Яндекс не разрешают добавлять такие расширения извне. Флаг --load-extension
// грузит его только на одну сессию (Chrome 158 его уже игнорирует), а CDP
// Extensions.loadUnpacked ставит расширение лишь до перезапуска — проверено.
//
// Поэтому кнопка в настройках делает всё, что можно автоматизировать:
//   • запускает браузер, если он не запущен;
//   • сама открывает страницу расширений (ввод адреса в адресную строку —
//     единственный способ, командная строка внутренние URL отбрасывает);
//   • кладёт в буфер путь к папке расширения;
//   • возвращает путь и состояние браузера, чтобы UI показал окно с шагами.
// Пользователю остаётся включить «Режим разработчика», нажать «Загрузить
// распакованное» и вставить путь.
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { extensionDir } = require('./extension-path')

const execFileAsync = promisify(execFile)

// PowerShell-скрипт: вывести окно браузера на передний план, вставить адрес
// страницы расширений в адресную строку и нажать Enter.
//
// Зачем: внутренние страницы (chrome://extensions, browser://extensions)
// браузеры не принимают из командной строки — ни при холодном запуске, ни при
// пересылке уже работающему экземпляру. Зато вставка в адресную строку
// работает. Клавиши отправляем только после проверки, что фокус действительно
// на окне браузера, иначе они уйдут в чужое приложение.
// Скрипт только из ASCII-символов — поэтому его можно положить в файл и
// запустить через -File. Кодировку base64 (-EncodedCommand) не используем:
// антивирусы массово блокируют именно её, и тогда навигация молча не работает.
const NAV_SCRIPT = `
param([string]$Proc, [string]$Exe, [string]$Url, [int]$MaxWait = 20, [string]$Expect = "")
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class SvcNav {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool at);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public static string Title(IntPtr h) {
    int len = GetWindowTextLength(h);
    if (len <= 0) return "";
    var sb = new StringBuilder(len + 2);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  // Главное окно браузера ищем перебором всех окон его процессов.
  // MainWindowHandle для этого не годится: у Chromium окно, свёрнутое в трей,
  // остаётся скрытым (IsWindowVisible = 0), и .NET отдаёт MainWindowHandle = 0 —
  // именно так работает Яндекс Браузер после закрытия окна.
  // Класс главного окна у Chrome, Edge и Яндекса — *WidgetWin_1.
  public static IntPtr FindMain(int[] pids) {
    IntPtr best = IntPtr.Zero;
    long bestArea = 0;
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      bool mine = false;
      for (int i = 0; i < pids.Length; i++) {
        if (pids[i] == (int)pid) { mine = true; break; }
      }
      if (!mine) return true;
      var cls = new StringBuilder(256);
      GetClassName(h, cls, cls.Capacity);
      if (cls.ToString().IndexOf("WidgetWin_1") < 0) return true;
      RECT r;
      if (!GetWindowRect(h, out r)) return true;
      long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (area > bestArea) { bestArea = area; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }
}
"@

function Get-ProcIds {
  return @(Get-Process -Name $Proc -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
}

# Ждём окно браузера. Если процесс есть, но окна нет (свёрнуто в трей) —
# один раз просим браузер показать окно: повторный запуск exe в уже работающем
# экземпляре открывает новое окно.
$deadline = (Get-Date).AddSeconds($MaxWait)
$h = [IntPtr]::Zero
$spawned = $false
while ((Get-Date) -lt $deadline) {
  $ids = Get-ProcIds
  if ($ids.Count -gt 0) {
    $h = [SvcNav]::FindMain([int[]]$ids)
    if ($h -ne [IntPtr]::Zero) { break }
    if (-not $spawned -and $Exe) {
      $spawned = $true
      try { Start-Process -FilePath $Exe | Out-Null } catch {}
    }
  }
  Start-Sleep -Milliseconds 400
}
if ($h -eq [IntPtr]::Zero) { Write-Output "NOWIN"; exit 0 }

$procId = 0
[void][SvcNav]::GetWindowThreadProcessId($h, [ref]$procId)

# Переводим окно на передний план и убеждаемся, что фокус именно на нём:
# иначе клавиши уйдут в другое приложение.
function Focus-Browser {
  [void][SvcNav]::ShowWindow($h, 9)
  $fgPid = 0
  $fgt = [SvcNav]::GetWindowThreadProcessId([SvcNav]::GetForegroundWindow(), [ref]$fgPid)
  $myt = [SvcNav]::GetCurrentThreadId()
  [void][SvcNav]::AttachThreadInput($myt, $fgt, $true)
  [void][SvcNav]::BringWindowToTop($h)
  [void][SvcNav]::SetForegroundWindow($h)
  [void][SvcNav]::SetFocus($h)
  [void][SvcNav]::AttachThreadInput($myt, $fgt, $false)
  Start-Sleep -Milliseconds 450
  for ($i = 0; $i -lt 6; $i++) {
    if ([SvcNav]::GetForegroundWindow() -eq $h) { return $true }
    (New-Object -ComObject WScript.Shell).AppActivate($procId) | Out-Null
    Start-Sleep -Milliseconds 350
  }
  return $false
}

function Test-Opened {
  if (-not $Expect) { return $false }
  $t = [SvcNav]::Title($h)
  foreach ($word in $Expect.Split("|")) {
    if ($word -and $t.Contains($word)) { return $true }
  }
  return $false
}

# До трёх попыток: свежезапущенный Chromium может ещё грузить стартовую
# страницу, и первая отправка клавиш теряется.
$focused = $false
for ($attempt = 1; $attempt -le 3; $attempt++) {
  if (-not (Focus-Browser)) { continue }
  $focused = $true
  Start-Sleep -Milliseconds 350
  [System.Windows.Forms.SendKeys]::SendWait("{F6}")
  Start-Sleep -Milliseconds 700
  [System.Windows.Forms.SendKeys]::SendWait("^a")
  Start-Sleep -Milliseconds 250
  [System.Windows.Forms.SendKeys]::SendWait($Url)
  Start-Sleep -Milliseconds 600
  [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
  # Ждём, пока страница откроется и заголовок окна это подтвердит.
  for ($i = 0; $i -lt 14; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Opened) { Write-Output ("OK" + $attempt); exit 0 }
  }
}
# Коды выхода не используем: Node считает любой ненулевой код ошибкой запуска
# и теряет вывод. Причину сообщаем строкой.
if ($focused) { Write-Output "NOTOPENED" } else { Write-Output "NOFOCUS" }
exit 0
`

// Экранирование для SendKeys: + ^ % ~ ( ) { } [ ] — служебные символы
function sendKeysEscape(text) {
  return String(text).replace(/[+^%~(){}[\]]/g, (ch) => `{${ch}}`)
}

// Открыть страницу расширений в уже запущенном браузере.
//
// Порядок клавиш: F6 (фокус в адресную строку) → Ctrl+A (выделить всё) →
// адрес → Enter, и так до трёх раз, пока заголовок окна не подтвердит, что
// страница расширений действительно открылась.
//   • F6 надёжнее Ctrl+L: проверено на Яндексе — Ctrl+L не успевал
//     примениться после перевода окна на передний план, и адрес дописывался к
//     прежнему (browser://extensionsbrowser://extensions).
//   • Ctrl+A нужен, чтобы выделение не зависело от того, был ли уже текст.
//   • Ctrl+T не подходит: адрес уходил в поиск по странице, а не в строку.
//   • Повторы нужны потому, что свежезапущенный браузер ещё загружает
//     стартовую страницу, и первая отправка клавиш теряется.
// Буфер обмена не используем: в менеджере паролей там может лежать пароль.
// Возвращает { ok, code } — код нужен, чтобы показать причину сбоя.
async function openExtensionsPage(b) {
  const scriptPath = path.join(require('node:os').tmpdir(), 'sentry-vault-open-extensions.ps1')
  try {
    fs.writeFileSync(scriptPath, NAV_SCRIPT, 'ascii')
  } catch (e) {
    return { ok: false, code: 'no-script' }
  }

  try {
    const { stdout } = await execFileAsync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-Proc',
        b.exe.replace(/\.exe$/i, ''),
        '-Exe',
        findExe(b) || 'none',
        '-Url',
        sendKeysEscape(b.extUrl),
        '-MaxWait',
        '20',
        '-Expect',
        b.titleWords.join('|'),
      ],
      { timeout: 150000, windowsHide: true },
    )
    const text = String(stdout).trim()
    if (/(^|\s)OK\d*/.test(text)) return { ok: true, code: 'ok' }
    if (/NOFOCUS/.test(text)) return { ok: false, code: 'no-focus' }
    if (/NOWIN/.test(text)) return { ok: false, code: 'no-window' }
    return { ok: false, code: 'not-opened' }
  } catch (e) {
    // Даже при ошибке запуска в stdout может быть полезная строка
    const partial = String((e && e.stdout) || '')
    if (/NOFOCUS/.test(partial)) return { ok: false, code: 'no-focus' }
    if (/NOWIN/.test(partial)) return { ok: false, code: 'no-window' }
    if (/(^|\s)OK\d*/.test(partial)) return { ok: true, code: 'ok' }
    // PowerShell заблокирован антивирусом или политикой
    return { ok: false, code: 'blocked' }
  } finally {
    try {
      fs.rmSync(scriptPath, { force: true })
    } catch {}
  }
}

const PF = process.env['ProgramFiles'] || 'C:\\Program Files'
const PF86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
const LOCAL = process.env['LOCALAPPDATA'] || ''

const BROWSERS = [
  {
    id: 'chrome',
    name: 'Chrome',
    kind: 'chromium',
    exe: 'chrome.exe',
    // адрес страницы расширений (его нельзя передать при холодном запуске —
    // браузеры блокируют внутренние URL из командной строки)
    extUrl: 'chrome://extensions/',
    // слова в заголовке окна, по которым видно, что страница открылась
    titleWords: ['Extensions', 'Расширения'],
    candidates: [
      path.join(PF, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(PF86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(LOCAL, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
  },
  {
    id: 'edge',
    name: 'Edge',
    kind: 'chromium',
    exe: 'msedge.exe',
    extUrl: 'edge://extensions/',
    titleWords: ['Extensions', 'Расширения'],
    candidates: [
      path.join(PF86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(PF, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
  },
  {
    id: 'yandex',
    name: 'Яндекс',
    kind: 'chromium',
    exe: 'browser.exe',
    extUrl: 'browser://extensions',
    titleWords: ['Extensions', 'Расширения', 'Дополнения'],
    candidates: [
      path.join(PF, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe'),
      path.join(PF86, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe'),
      path.join(LOCAL, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe'),
    ],
  },
  {
    // Pipe Browser (ранее SKBrowser, SKSoft) — браузер на Chromium/Electron со
    // встроенной поддержкой Sentry Vault: расширение ему не нужно, автозаполнение
    // работает через собственный модуль браузера (X-SV-Client: skbrowser —
    // внутренний идентификатор сохранён после переименования).
    id: 'skbrowser',
    name: 'Pipe Browser',
    kind: 'skbrowser',
    builtin: true,
    exe: 'Pipe.exe',
    // старые установки SKBrowser тоже находим, чтобы выбор не сломался
    legacyExes: ['SKBrowser.exe'],
    candidates: [
      path.join(LOCAL, 'Programs', 'Pipe', 'Pipe.exe'),
      path.join(PF, 'Pipe', 'Pipe.exe'),
      path.join(PF86, 'Pipe', 'Pipe.exe'),
      path.join(LOCAL, 'Programs', 'SKBrowser', 'SKBrowser.exe'),
      path.join(PF, 'SKBrowser', 'SKBrowser.exe'),
      path.join(PF86, 'SKBrowser', 'SKBrowser.exe'),
    ],
  },
  {
    id: 'firefox',
    name: 'Firefox',
    kind: 'firefox',
    exe: 'firefox.exe',
    extUrl: 'about:debugging#/runtime/this-firefox',
    candidates: [
      path.join(PF, 'Mozilla Firefox', 'firefox.exe'),
      path.join(PF86, 'Mozilla Firefox', 'firefox.exe'),
      path.join(LOCAL, 'Mozilla Firefox', 'firefox.exe'),
    ],
  },
]

// Путь из реестра (App Paths) — для нестандартных мест установки.
// Вывод reg.exe читаем как latin1: кириллица в пути превратится в мусор и
// просто не пройдёт проверку existsSync, ложных срабатываний не будет.
function fromRegistry(exe) {
  const keys = [
    `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`,
    `HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`,
    `HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`,
  ]
  for (const key of keys) {
    try {
      const out = execFileSync('reg', ['query', key, '/ve'], {
        encoding: 'latin1',
        windowsHide: true,
        timeout: 4000,
      })
      const m = /REG_(?:SZ|EXPAND_SZ)\s+(.+)$/m.exec(String(out))
      if (!m) continue
      const p = m[1].trim().replace(/^"|"$/g, '')
      if (p && fs.existsSync(p)) return p
    } catch {
      // ключа нет — идём дальше
    }
  }
  return null
}

// Ещё один способ регистрации браузера — клиент Интернета
// (HKCU\Software\Clients\StartMenuInternet\<Имя>\shell\open\command).
// Pipe Browser (ранее SKBrowser) пишет путь к exe именно туда, а не в App Paths.
function fromInternetClient(exe) {
  const name = path.basename(exe, path.extname(exe))
  if (!name) return null
  const keys = [
    `HKCU\\Software\\Clients\\StartMenuInternet\\${name}\\shell\\open\\command`,
    `HKLM\\Software\\Clients\\StartMenuInternet\\${name}\\shell\\open\\command`,
    `HKLM\\Software\\WOW6432Node\\Clients\\StartMenuInternet\\${name}\\shell\\open\\command`,
  ]
  for (const key of keys) {
    try {
      const out = execFileSync('reg', ['query', key, '/ve'], {
        encoding: 'latin1',
        windowsHide: true,
        timeout: 4000,
      })
      const m = /REG_(?:SZ|EXPAND_SZ)\s+(.+)$/m.exec(String(out))
      if (!m) continue
      // В значении командная строка: "C:\...\Pipe.exe" -- "%1"
      const raw = m[1].trim()
      const q = /^"([^"]+)"/.exec(raw)
      const p = q ? q[1] : raw.split(/\s+/)[0]
      if (p && fs.existsSync(p)) return p
    } catch {
      // ключа нет — идём дальше
    }
  }
  return null
}

function findExe(browser) {
  for (const c of browser.candidates) {
    try {
      if (c && fs.existsSync(c)) return c
    } catch {}
  }
  const exes = [browser.exe].concat(browser.legacyExes || [])
  for (const exe of exes) {
    const p = fromRegistry(exe) || fromInternetClient(exe)
    if (p) return p
  }
  return null
}

// Запущен ли браузер: tasklist не зависит от локали, если искать имя exe.
function isRunning(exe) {
  try {
    const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/FO', 'CSV', '/NH'], {
      encoding: 'latin1',
      windowsHide: true,
      timeout: 5000,
    })
    return String(out).toLowerCase().includes(exe.toLowerCase())
  } catch {
    return false
  }
}

// Список браузеров для UI: какие установлены.
// builtin — браузер уже работает с Sentry Vault без расширения.
function list() {
  return BROWSERS.map((b) => ({ id: b.id, name: b.name, installed: !!findExe(b), builtin: !!b.builtin }))
}

// ---------------------------------------------------------------------------
// Firefox: постоянная установка
// ---------------------------------------------------------------------------
//
// Firefox не принимает неподписанные расширения на постоянной основе —
// проверено: подписанный xpi из AMO ставится политикой, наш неподписанный
// отклоняется. Подписанный xpi кладётся рядом со сборкой (firefox-signed/),
// после чего политика ExtensionSettings ставит расширение навсегда.
function firefoxSignedXpi() {
  const root = extensionDir()
  if (!root) return null
  const candidates = [
    path.join(root, 'firefox-signed', 'sentry-vault.xpi'),
    path.join(root, '..', 'firefox-signed', 'sentry-vault.xpi'),
  ]
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c
    } catch {}
  }
  return null
}

// Записать policies.json рядом с firefox.exe. В Program Files нужны права
// администратора, поэтому при отказе доступа запускаем копирование с UAC.
async function writeFirefoxPolicy(exe, xpi) {
  const dist = path.join(path.dirname(exe), 'distribution')
  const file = path.join(dist, 'policies.json')
  const installUrl = 'file:///' + xpi.replace(/\\/g, '/')

  // Сохраняем чужие политики, если файл уже есть
  let policies = {}
  try {
    if (fs.existsSync(file)) {
      const cur = JSON.parse(fs.readFileSync(file, 'utf8'))
      policies = (cur && cur.policies) || {}
    }
  } catch {}
  policies.ExtensionSettings = Object.assign({}, policies.ExtensionSettings || {}, {
    'sentry-vault@example.com': { installation_mode: 'force_installed', install_url: installUrl },
  })

  const json = JSON.stringify({ policies }, null, 2)
  try {
    fs.mkdirSync(dist, { recursive: true })
    fs.writeFileSync(file, json, 'utf8')
    return { ok: true, needsAdmin: false, file }
  } catch {
    // Нет прав (Program Files). Готовим файл политики во временной папке и
    // просим повышение через UAC, чтобы его просто скопировали.
    // Скрипт только из ASCII и запускается через -File: кодировку base64
    // (-EncodedCommand) антивирусы массово блокируют.
    const tmp = path.join(require('node:os').tmpdir(), 'sentry-vault-ff-policy.json')
    const scriptPath = path.join(require('node:os').tmpdir(), 'sentry-vault-ff-policy.ps1')
    try {
      fs.writeFileSync(tmp, json, 'utf8')
      const ps = [
        '$ErrorActionPreference = "Stop"',
        `$dir = ${JSON.stringify(dist)}`,
        `$file = ${JSON.stringify(file)}`,
        `$src = ${JSON.stringify(tmp)}`,
        'New-Item -ItemType Directory -Path $dir -Force | Out-Null',
        'Copy-Item -LiteralPath $src -Destination $file -Force',
        'exit 0',
      ].join('\r\n')
      fs.writeFileSync(scriptPath, ps, 'ascii')
      await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${scriptPath}'`,
        ],
        { timeout: 120000, windowsHide: true },
      )
      const ok = fs.existsSync(file)
      return { ok, needsAdmin: true, file }
    } catch {
      return { ok: false, needsAdmin: true, file }
    } finally {
      try {
        fs.rmSync(scriptPath, { force: true })
      } catch {}
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
    }
  }
}

// Кнопка «установить»: запускаем браузер и открываем в нём страницу расширений,
// плюс кладём в буфер путь к папке для шага «Загрузить распакованное».
//
// Проверено на практике (Chrome/Edge/Яндекс): внутренние страницы
// (chrome://extensions, browser://extensions) браузеры НЕ открывают из
// командной строки ни при холодном запуске, ни при пересылке уже запущенному
// экземпляру — адрес молча отбрасывается. Зато ввод адреса в адресную строку
// работает, поэтому приложение делает это за пользователя (openExtensionsPage).
async function install(id) {
  const b = BROWSERS.find((x) => x.id === id)
  if (!b) return { ok: false, error: 'Неизвестный браузер' }
  // Pipe Browser поддерживает Sentry Vault сам — расширение ему не нужно
  if (b.builtin) return { ok: false, error: `${b.name} работает с Sentry Vault без расширения` }

  const exe = findExe(b)
  if (!exe) return { ok: false, error: `${b.name} не найден на этом компьютере` }

  const root = extensionDir()
  if (!root) return { ok: false, error: 'Папка расширения не найдена' }

  // Firefox грузит файл manifest.json, Chromium — папку chrome/ целиком
  const isFirefox = b.kind === 'firefox'
  const target = isFirefox ? path.join(root, 'firefox', 'manifest.json') : path.join(root, 'chrome')
  if (!fs.existsSync(target)) return { ok: false, error: 'Файлы расширения не найдены' }

  const running = isRunning(b.exe)
  let launched = false
  let nav = { ok: false, code: 'skipped' }
  let permanent = false
  let adminPrompt = false

  // Firefox: если есть подписанный xpi — ставим навсегда через политику.
  if (isFirefox) {
    const signed = firefoxSignedXpi()
    if (signed) {
      const r = await writeFirefoxPolicy(exe, signed)
      permanent = r.ok
      adminPrompt = r.needsAdmin
    }
  }

  try {
    if (isFirefox) {
      // Постоянная установка (подписанный xpi) не требует about:debugging —
      // показываем список дополнений. Иначе открываем страницу отладки, где
      // загружается временное дополнение.
      // Обе вкладки открываются и в уже запущенном Firefox.
      const url = permanent ? 'about:addons' : b.extUrl
      spawn(exe, ['-new-tab', url], { detached: true, stdio: 'ignore' }).unref()
      launched = true
      nav = { ok: true, code: permanent ? 'permanent' : 'ok' }
    } else {
      if (!running) {
        // Chromium запускаем без адреса: внутренний URL он всё равно отбросит
        spawn(exe, [], { detached: true, stdio: 'ignore' }).unref()
        launched = true
      }
      // …зато ввод адреса в адресную строку работает — делаем это за пользователя
      nav = await openExtensionsPage(b)
    }
  } catch {
    launched = false
    nav = { ok: false, code: 'spawn' }
  }
  const navigated = nav.ok

  // Если страницу открыть не удалось, в буфере нужен АДРЕС (пользователь
  // вставит его в адресную строку), а не путь к папке — иначе Ctrl+V вставит
  // путь и браузер уйдёт в поиск. Путь остаётся доступен кнопкой в окне.
  const toCopy = navigated ? target : b.extUrl
  let copied = toCopy
  try {
    require('electron').clipboard.writeText(toCopy)
  } catch (e) {
    return { ok: false, error: 'Не удалось скопировать: ' + String((e && e.message) || e) }
  }

  // Проводник нужен только если страницу расширений открыть не удалось:
  // иначе он закроет собой браузер, и шаг 1 станет неочевидным.
  let opened = false
  if (!navigated) {
    try {
      const err = await require('electron').shell.openPath(isFirefox ? path.dirname(target) : target)
      opened = !err
    } catch {}
  }

  return {
    ok: true,
    id: b.id,
    browser: b.name,
    path: target,
    extUrl: b.extUrl,
    copied,
    launched,
    navigated,
    navCode: nav.code,
    permanent,
    adminPrompt,
    running,
    opened,
  }
}

// Открыть ссылку в конкретном браузере. id === 'default' (или пусто) —
// открыть в браузере по умолчанию средствами системы.
function openWith(id, url) {
  let target
  try {
    target = new URL(String(url))
  } catch {
    return { ok: false, error: 'Некорректная ссылка' }
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return { ok: false, error: 'Разрешены только http/https' }
  }

  const { shell } = require('electron')
  if (!id || id === 'default') {
    shell.openExternal(target.toString())
    return { ok: true, id: 'default', browser: 'браузер по умолчанию' }
  }

  const b = BROWSERS.find((x) => x.id === id)
  if (!b) return { ok: false, error: 'Неизвестный браузер' }
  const exe = findExe(b)
  if (!exe) return { ok: false, error: `${b.name} не найден на этом компьютере` }

  try {
    spawn(exe, [target.toString()], { detached: true, stdio: 'ignore' }).unref()
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) }
  }
  return { ok: true, id: b.id, browser: b.name, builtin: !!b.builtin }
}

// Открыть папку расширения для конкретного браузера (из диалога установки).
async function openFolder(id) {
  const b = BROWSERS.find((x) => x.id === id)
  if (!b) return { ok: false, error: 'Неизвестный браузер' }
  const root = extensionDir()
  if (!root) return { ok: false, error: 'Папка расширения не найдена' }
  const dir = b.kind === 'firefox' ? path.join(root, 'firefox') : path.join(root, 'chrome')
  if (!fs.existsSync(dir)) return { ok: false, error: 'Файлы расширения не найдены' }
  try {
    const err = await require('electron').shell.openPath(dir)
    return err ? { ok: false, error: err } : { ok: true, path: dir }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) }
  }
}

module.exports = { list, install, openWith, openFolder }
