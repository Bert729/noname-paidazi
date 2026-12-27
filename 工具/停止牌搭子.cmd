@echo off
setlocal
cd /d "%~dp0.."
set "PAIDAZI_PORT=8094"
node packages\extension\paidazi\src\launch.js stop
if errorlevel 1 pause
