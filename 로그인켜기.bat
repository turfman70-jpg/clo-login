@echo off
chcp 65001 >nul
cd /d "%~dp0"
netstat -ano | findstr ":4900 " | findstr LISTENING >nul && (echo 클로 로그인이 이미 켜져 있습니다. http://localhost:4900 & timeout /t 3 >nul & exit /b 0)
start "클로 로그인 [4900]" /min node server.js
echo 클로 로그인을 켰습니다. http://localhost:4900
timeout /t 3 >nul
