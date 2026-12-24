@echo off
rem Sets up the shop PC as the Alterique till. Double-click it once.
rem Safe to run again at any time. The work is done by agent\windows\install-till.ps1.
title Alterique Till - set up
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0agent\windows\install-till.ps1" %*
echo.
pause
