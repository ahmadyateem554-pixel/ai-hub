@echo off
cd /d "%~dp0"
if "%PORT%"=="" set PORT=4317
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:%PORT%"
node server.js
pause
