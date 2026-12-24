@echo off
rem Undoes install-till.bat: removes the icon, stops the till and the print agent
rem starting with Windows, and puts sleep and printer settings back.
title Alterique Till - remove
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0agent\windows\uninstall-till.ps1" %*
echo.
pause
