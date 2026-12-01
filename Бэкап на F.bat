@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backup.ps1" %*
if errorlevel 1 (
  echo.
  echo Backup failed.
) else (
  echo.
  echo Backup finished.
)
pause
