@echo off
cd /d "%~dp0..\.."
echo Open http://127.0.0.1:18956/ in a browser. Press Ctrl+C to stop.
tools\node\node.exe --experimental-sqlite tools\town\start.mjs
if errorlevel 1 pause
