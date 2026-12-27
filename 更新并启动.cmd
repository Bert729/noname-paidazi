@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node scripts\prepare-paidazi.js --pull
if errorlevel 1 (
	pause
	exit /b 1
)
call "启动牌搭子.cmd"
