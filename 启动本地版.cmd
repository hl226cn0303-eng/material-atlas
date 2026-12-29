@echo off
cd /d "%~dp0"
set "NODE_EXE=D:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo ============================================
echo   Material Atlas LOCAL - start services
echo ============================================

rem Stop any previous instance by port, so we never get a stale/duplicate process.
for %%P in (4277 4280) do (
  for /f "tokens=5" %%PID in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    taskkill /PID %%PID /F >nul 2>nul
  )
)
if exist "%~dp0data\runtime\desktop.lock" rd /s /q "%~dp0data\runtime\desktop.lock" >nul 2>nul

rem Start the two services as independent hidden processes.
start "MaterialAtlasWeb" /min "%NODE_EXE%" server.mjs --image-auth=manual --port=4277
start "MaterialAtlasShare" /min "%NODE_EXE%" scripts\share.mjs --port=4280 --upstream=http://127.0.0.1:4277 --host=127.0.0.1 --base-path=

timeout /t 4 /nobreak >nul
start "" http://localhost:4277/
echo.
echo Opened http://localhost:4277/ in your browser.
echo Two minimized windows (Web / Share) are the local service - keep them open.
echo To stop later, run "停止本地版.cmd".
timeout /t 6 /nobreak >nul
