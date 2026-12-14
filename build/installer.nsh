; Sentry Vault — подготовка к установке.
;
; NSIS не может перезаписать SentryVault.exe, resources\app.asar и
; better_sqlite3.node, пока приложение запущено: файлы заблокированы
; процессом, и установка падает с ошибкой записи файла.
;
; Поэтому перед установкой аккуратно закрываем приложение: сначала обычным
; taskkill (как «Выход»), затем принудительно — если остались процессы.
; Комментарии на латинице: makensis читает include в ANSI-кодировке.

!macro customInit
  nsExec::Exec 'taskkill /IM SentryVault.exe /T'
  Sleep 1200
  nsExec::Exec 'taskkill /F /IM SentryVault.exe /T'
  Sleep 600
!macroend
