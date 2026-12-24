@echo off
rem Starts the Alterique print agent and restarts it if it ever stops.
rem install-till.bat starts it (minimised) every time Windows starts. If it is
rem ever closed, restarting the PC or double-clicking this file brings it back.
title Alterique printer - keep this window open
cd /d "%~dp0"
:loop
node print-agent.mjs
echo.
echo The printer agent stopped. Restarting in 5 seconds... (close this window to stop it)
timeout /t 5 /nobreak >nul
goto loop
