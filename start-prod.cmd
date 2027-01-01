@echo off
cd /d "%~dp0"
echo Starting KissDrama Production Server (http://localhost:4000)...
call npm.cmd start
pause
