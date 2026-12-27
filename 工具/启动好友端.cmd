@echo off
setlocal
cd /d "%~dp0.."
set "PAIDAZI_PORT=8094"
if exist "output\paidazi\localhost-run.known_hosts" set "PAIDAZI_TUNNEL=localhost.run"
node packages\extension\paidazi\src\launch.js join
if errorlevel 1 pause
