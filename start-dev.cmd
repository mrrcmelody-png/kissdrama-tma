@echo off
cd /d "%~dp0"
echo Starting KissDrama Dev Mode (Frontend :5173 + Backend :4000)...
call npm.cmd run dev
pause
