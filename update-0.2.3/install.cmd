@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Используй Node.js из установки SillyTavern.
  pause
  exit /b 1
)
set "SM024_PATH=%~1"
set "SM024_PAUSE="
if not defined SM024_PATH (
  set "SM024_PAUSE=1"
  set /p "SM024_PATH=Перетащи сюда папку SillyTavern или Smart-Memory и нажми Enter: "
)
if not defined SM024_PATH exit /b 1
set "SM024_PATH=%SM024_PATH:"=%"
node "%~dp0patch.cjs" install "%SM024_PATH%"
set "SM024_RC=%errorlevel%"
if defined SM024_PAUSE pause
exit /b %SM024_RC%
