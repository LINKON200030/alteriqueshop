@echo off
rem Starts the Alterique print agent and restarts it if it ever stops.
rem Put a shortcut to this file on the desktop named "Start Alterique printer",
rem and one in the Startup folder (Win+R, shell:startup) so it starts with Windows.
title Alterique printer - keep this window open
cd /d "%~dp0"
:loop
node print-agent.mjs
echo.
echo The printer agent stopped. Restarting in 5 seconds... (close this window to stop it)
timeout /t 5 /nobreak >nul
goto loop
