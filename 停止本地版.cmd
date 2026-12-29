@echo off
echo Stopping Material Atlas LOCAL services...
for %%P in (4277 4280) do (
  for /f "tokens=5" %%PID in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    taskkill /PID %%PID /F >nul 2>nul & echo Stopped port %%P (PID %%PID)
  )
)
echo Done.
timeout /t 3 /nobreak >nul
