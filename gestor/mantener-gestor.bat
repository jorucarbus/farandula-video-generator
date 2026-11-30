@echo off
rem Mantiene vivo el gestor: si node se cierra por cualquier motivo, lo anota y lo vuelve a abrir a los 3 segundos.
rem Para apagarlo de verdad usa DETENER-SUPERAPP.bat (deja data-motor\gestor\detener.flag y esta ventana termina).
rem Solo ASCII (sin tildes) y sin chcp 65001: ver la nota de INICIAR-SUPERAPP.bat.
cd /d "%~dp0.."
:otra
if exist "data-motor\gestor\detener.flag" goto :fin
node gestor\servidor.js >> data-motor\gestor\consola.log 2>&1
echo [%date% %time%] el gestor termino (codigo %errorlevel%); se vuelve a abrir en 3 s >> data-motor\gestor\consola.log
if exist "data-motor\gestor\detener.flag" goto :fin
timeout /t 3 /nobreak >nul
goto :otra
:fin
exit /b 0