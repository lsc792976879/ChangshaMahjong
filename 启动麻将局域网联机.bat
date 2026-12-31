@echo off
setlocal
cd /d "%~dp0"
"%~dp0tools\node\node.exe" "tools\lan.mjs"
pause
