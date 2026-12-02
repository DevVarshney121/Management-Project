@echo off
title The Elite Stay PG - Management Project
cd /d "%~dp0"
echo ======================================================
echo   Starting The Elite Stay PG - Management Project
echo ======================================================
echo.
if not exist "node_modules" (
  echo Installing packages for first run...
  call npm install
)
start "" http://localhost:3000
node server.js
pause
