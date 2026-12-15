@echo off
chcp 65001 >nul
rem 클로 로그인은 클로 프로(4800) 안에서 같이 켜져요 (사장님 2026-12-15 "두 개 합쳐") — 4900 문도 클로 프로가 엶
cd /d "%~dp0..\클로입구"
netstat -ano | findstr ":4800 " | findstr LISTENING >nul && (echo 클로 프로(로그인 포함)가 이미 켜져 있습니다. http://localhost:4800 & timeout /t 3 >nul & exit /b 0)
start "클로 프로 + 로그인 [4800 · 4900]" /min node 서버\server.js
echo 클로 프로(로그인 포함)를 켰습니다. http://localhost:4800
timeout /t 3 >nul
