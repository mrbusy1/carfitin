@echo off
title Carfitin - by Mr.Busy
cd /d "%~dp0"

rem Clear the host's Node-mode flag so Electron starts as a desktop app.
set "ELECTRON_RUN_AS_NODE="

if exist "dist\win-unpacked\Carfitin.exe" (
  start "" "dist\win-unpacked\Carfitin.exe"
  exit /b 0
)

rem Older builds shipped as "CarRuler Desktop.exe" - keep them launchable.
if exist "dist\win-unpacked\CarRuler Desktop.exe" (
  start "" "dist\win-unpacked\CarRuler Desktop.exe"
  exit /b 0
)

if exist "node_modules\electron\dist\electron.exe" (
  start "" "node_modules\electron\dist\electron.exe" .
  exit /b 0
)

rem Fallback: run the fully functional renderer in the default browser.
start "" "index.html"
exit /b 0
