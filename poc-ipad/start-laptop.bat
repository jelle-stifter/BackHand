@echo off
rem Dubbelklik: start de server (als die nog niet draait) en opent de laptop-pagina.
cd /d "%~dp0"
netstat -ano | find ":8443 " | find "LISTENING" >nul
if %errorlevel%==0 (
  echo De server draait al.
  start "" https://localhost:8443/laptop
  exit /b
)
if not exist node_modules call npm install
start "" https://localhost:8443/laptop
echo Server draait. Laat dit venster open. Stoppen: sluit dit venster.
node server.js
pause
