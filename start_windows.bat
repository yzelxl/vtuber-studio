@echo off
chcp 65001 >nul
setlocal
title VTuber Studio LIVE2D

cd /d "%~dp0app"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [!] Node.js is not installed.
  echo     Download LTS from https://nodejs.org/ and run start_windows.bat again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\ws" (
  echo Installing runtime dependency (ws)...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo [!] npm install failed. Check internet connection and try again.
    pause
    exit /b 1
  )
)

node server.mjs --open
if errorlevel 1 (
  echo.
  echo [!] Server exited with an error.
  pause
)
