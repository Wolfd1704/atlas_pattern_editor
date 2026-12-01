@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem ===== settings =====
set SYMBOL=BTCUSDT
set INTERVAL=5m
set LIMIT=48
rem ====================

echo.
echo Loading %SYMBOL% %INTERVAL%, last %LIMIT% closed bars...
echo.

node atlas_csv_fetch.js --symbol=%SYMBOL% --interval=%INTERVAL% --limit=%LIMIT%

echo.
pause
