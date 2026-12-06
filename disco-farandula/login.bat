@echo off
rem Iniciar sesion en Telegram y ligar los 4 canales. Correr en TU terminal, con el disco APAGADO
rem (pestana Archivo del gestor > Apagar disco). Uso: login.bat            (sesion + canales)
rem                                                 login.bat canales    (solo ligar canales)
rem                                                 login.bat agregar ^<carpeta^> ^<nombre del canal^>
if "%DISCO_DATOS%"=="" set "DISCO_DATOS=%USERPROFILE%\disco-farandula"
cd /d "%~dp0"
"%DISCO_DATOS%\.venv\Scripts\python.exe" login.py %*
pause
