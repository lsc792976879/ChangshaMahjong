@echo off
setlocal
cd /d "%~dp0"
set "URL=http://127.0.0.1:8796/"
curl.exe --noproxy "*" --silent --fail --max-time 2 "%URL%game3d.html" >nul
if not errorlevel 1 goto open
start "Lixian Mahjong Server" /min "%~dp0tools\node\node.exe" --experimental-sqlite "server\mj_server.mjs" --host 127.0.0.1 --port 8796 --lan 8798 --udp 0
for /L %%i in (1,1,10) do (
  timeout /t 1 /nobreak >nul
  curl.exe --noproxy "*" --silent --fail --max-time 2 "%URL%game3d.html" >nul
  if not errorlevel 1 goto open
)
echo Server failed to start. Please check port 8796.
pause
exit /b 1
:open
start "" "%URL%"
