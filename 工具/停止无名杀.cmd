@echo off
setlocal
cd /d "%~dp0.."
node scripts\local-game.js stop
if errorlevel 1 pause
