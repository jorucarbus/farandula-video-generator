@echo off
rem Enciende el disco de Telegram de farandula (http://127.0.0.1:8095). Datos en DISCO_DATOS (por defecto C:\Users\jorucarbus\disco-farandula).
rem Si se pasa un 1er argumento, la salida va a ese registro (asi lo lanza el gestor).
if "%DISCO_DATOS%"=="" set "DISCO_DATOS=%USERPROFILE%\disco-farandula"
cd /d "%~dp0"
if "%~1"=="" ( "%DISCO_DATOS%\.venv\Scripts\python.exe" server.py ) else ( "%DISCO_DATOS%\.venv\Scripts\python.exe" server.py >> "%~1" 2>&1 )
