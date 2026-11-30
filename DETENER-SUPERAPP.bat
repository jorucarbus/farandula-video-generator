@echo off
rem Apaga el gestor y el Selector de la superapp (no cierra Firefox).
rem detener.flag avisa a mantener-gestor.bat que no vuelva a abrir el gestor.
if not exist "%~dp0data-motor\gestor" mkdir "%~dp0data-motor\gestor"
echo alto> "%~dp0data-motor\gestor\detener.flag"
taskkill /FI "WINDOWTITLE eq Gestor de la superapp*" /T /F >nul 2>nul
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'gestor.servidor.js|mantener-gestor|selector_tiktok.py|lanzar-selector' -and $_.CommandLine -notmatch 'powershell' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
taskkill /FI "WINDOWTITLE eq Selector de videos*" /T /F >nul 2>nul
echo Superapp apagada.
timeout /t 2 /nobreak >nul