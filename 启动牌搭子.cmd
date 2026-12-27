@echo off
setlocal
cd /d "%~dp0"
if exist ".git" if exist "scripts\prepare-paidazi.js" (
	node scripts\prepare-paidazi.js
	if errorlevel 1 (
		pause
		exit /b 1
	)
)
set "PAIDAZI_PORT=8094"
if exist "output\paidazi\localhost-run.known_hosts" set "PAIDAZI_TUNNEL=localhost.run"
node packages\extension\paidazi\src\launch.js
if errorlevel 1 pause
