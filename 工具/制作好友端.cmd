@echo off
setlocal
cd /d "%~dp0.."
node packages\extension\paidazi\src\pack-desktop.js
pause
