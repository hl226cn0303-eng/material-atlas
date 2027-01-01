@echo off
cd /d "%~dp0"
set "NODE_EXE=D:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo ============================================
echo   Material Atlas PHONE mode (LAN access)
echo ============================================

rem Stop any previous instance by port.
for %%P in (4277 4280) do (
  for /f "tokens=5" %%PID in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    taskkill /PID %%PID /F >nul 2>nul
  )
)

rem Bind to all interfaces so phones on the same WiFi can connect.
start "MaterialAtlasWeb" /min "%NODE_EXE%" server.mjs --image-auth=manual --port=4277 --host=0.0.0.0

timeout /t 4 /nobreak >nul
start "" http://localhost:4277/

echo.
echo Service started. On your phone (SAME WiFi as this PC), open:
echo.
echo     http://192.168.3.171:4277/
echo.
echo If this IP stops working later (WiFi IP can change), run "ipconfig"
echo and use the IPv4 address of your WLAN adapter, port 4277.
echo.
echo If the phone cannot connect at all, run this ONCE as Administrator:
echo.
echo     netsh advfirewall firewall add rule name="MaterialAtlas" dir=in action=allow protocol=TCP localport=4277
echo.
echo To stop the service, close the minimized "MaterialAtlasWeb" window
echo or run the stop script.
timeout /t 10 /nobreak >nul
