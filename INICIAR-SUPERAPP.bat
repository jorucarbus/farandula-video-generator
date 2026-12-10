@echo off
rem Superapp: gestor de la biblioteca + Selector de videos + crear video, dentro de un Firefox propio.
rem  - Selector (Python, puerto 8765) y gestor (Node, puerto 3100) arrancan en segundo plano.
rem  - Firefox se abre con un PERFIL PROPIO (..\superapp-firefox-perfil): ahi inicias sesion en tus redes y el Selector lee esas mismas cookies.
rem IMPORTANTE: este archivo debe quedar SOLO en ASCII (sin tildes) y SIN "chcp 65001". Con chcp 65001 y tildes, cmd se salta
rem lineas: PERFIL y SELECTOR_DIR quedaban vacios, Firefox usaba la carpeta del repo como perfil y el Selector no arrancaba (2026-11-28).
setlocal
cd /d "%~dp0"
for %%I in ("%~dp0..") do set "BASE=%%~fI"
set "SELECTOR_DIR=%BASE%\selector-videos"
set "PERFIL=%BASE%\superapp-firefox-perfil"
if not defined BASE goto :sinbase
if "%BASE%"=="" goto :sinbase
if not exist "data-motor\gestor" mkdir "data-motor\gestor"

rem Si el gestor esta renderizando, NO se reinicia (se perderia el render). Si esta libre o es una version vieja, se reemplaza.
set "GESTOR_OCUPADO=0"
powershell -NoProfile -Command "try{$r=Invoke-RestMethod http://127.0.0.1:3100/api/salud -TimeoutSec 3; if($r.corriendo){exit 0}else{exit 1}}catch{exit 1}" >nul 2>nul && set "GESTOR_OCUPADO=1"
if "%GESTOR_OCUPADO%"=="1" (
  echo El gestor esta trabajando en un video: lo dejo abierto y solo reinicio el Selector.
  powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'selector_tiktok.py' -and $_.CommandLine -notmatch 'powershell' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
) else (
  powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'gestor.servidor.js|mantener-gestor|selector_tiktok.py' -and $_.CommandLine -notmatch 'powershell' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
)

if not exist "%PERFIL%" mkdir "%PERFIL%"
if not exist "%PERFIL%\user.js" copy /y "%~dp0gestor\firefox\user.js" "%PERFIL%\user.js" >nul
set "SELECTOR_NAVEGADOR=firefox"
set "SELECTOR_PERFIL_FIREFOX=%PERFIL%"

rem El Selector lo enciende el gestor, sin ventana (a los 5 s de arrancar; cada 30 s si se cayo).
if not exist "%SELECTOR_DIR%\selector_tiktok.py" echo No encuentro el Selector en %SELECTOR_DIR% - solo se abre el gestor.
rem La salida del gestor queda en data-motor\gestor\consola.log (si se cae, ahi y en servidor.log esta el motivo).
if exist "data-motor\gestor\detener.flag" del "data-motor\gestor\detener.flag"
rem El gestor corre dentro de mantener-gestor.bat: si se cierra solo, se vuelve a abrir (y queda anotado en consola.log).
if "%GESTOR_OCUPADO%"=="0" start "Gestor de la superapp" /min cmd /c ""%~dp0gestor\mantener-gestor.bat""
for /l %%i in (1,1,15) do (
  powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient('127.0.0.1',3100)).Close();exit 0}catch{exit 1}" >nul 2>nul && goto :gestorlisto
  timeout /t 1 /nobreak >nul
)
echo Aviso: el gestor no respondio en el puerto 3100; revisa data-motor\gestor\consola.log
:gestorlisto
for /l %%i in (1,1,40) do (
  powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient('127.0.0.1',8765)).Close();exit 0}catch{exit 1}" >nul 2>nul && goto :listo
  timeout /t 1 /nobreak >nul
)
echo Aviso: el Selector no respondio en el puerto 8765; revisa data-motor\selector.log
:listo

where firefox >nul 2>nul
if %errorlevel%==0 (
  start "" firefox -no-remote -profile "%PERFIL%" "http://127.0.0.1:3100"
) else (
  echo No encuentro Firefox: abro el navegador predeterminado. Las sesiones de las redes necesitan Firefox.
  start "" "http://127.0.0.1:3100"
)
echo.
echo Superapp en marcha. Puedes cerrar esta ventana; para apagarla usa DETENER-SUPERAPP.bat
rem "auto" = arranque con Windows (tarea programada): sin pausa al final
if /i "%~1"=="auto" exit /b 0
pause
exit /b 0

:sinbase
echo ERROR: no pude calcular la carpeta de la superapp. No abro Firefox para no ensuciar el repositorio.
pause
exit /b 1
