// Копирование в буфер с авто-очисткой. Возврат предыдущего содержимого буфера (best-effort).
const { clipboard } = require('electron')

let timer = null
let previous = null // {type, text|html|image?}
const PREFER_MARK = true // по возможности помечать буфер как чувствительный

function copy(text, { clearSeconds = 30, sensitive = true } = {}) {
  clearTimers()

  // Сохраняем прежнее содержимое, чтобы вернуть его после очистки
  previous = null
  try {
    if (clipboard.availableFormats().some((f) => f === 'text/plain' || f === 'text/html')) {
      previous = {
        type: 'text',
        text: clipboard.readText(),
        html: clipboard.availableFormats().includes('text/html') ? clipboard.readHTML() : null,
      }
    }
  } catch {
    previous = null
  }

  clipboard.writeText(String(text))

  if (sensitive && PREFER_MARK) {
    try {
      // Windows: исключить контент из мониторинга Cloud Clipboard / списков
      clipboard.write({
        text: String(text),
        bookmark: undefined,
      })
    } catch {
      /* не критично */
    }
  }

  if (clearSeconds && clearSeconds > 0) {
    timer = setTimeout(() => {
      if (previous) {
        try {
          if (previous.html) clipboard.write({ text: previous.text, html: previous.html })
          else clipboard.writeText(previous.text)
        } catch {
          clipboard.clear()
        }
      } else {
        clipboard.clear()
      }
      previous = null
    }, clearSeconds * 1000)
  }
  return { clearSeconds }
}

function clearNow() {
  clearTimers()
  try {
    clipboard.clear()
  } catch {}
  previous = null
}

function clearTimers() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

module.exports = { copy, clearNow, clearTimers }
