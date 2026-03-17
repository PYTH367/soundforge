@echo off
title SoundForge — Starting...
color 0A

echo.
echo  ================================================
echo   SoundForge — Virtual Music Studio
echo  ================================================
echo.

:: Check Node.js
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] Node.js is NOT installed!
    echo.
    echo  Please download and install Node.js from:
    echo  https://nodejs.org  (choose LTS version)
    echo.
    pause
    exit /b
)

echo  [OK] Node.js found: 
node --version

:: Install dependencies if needed
if not exist "backend\node_modules" (
    echo.
    echo  Installing dependencies for first time...
    echo  This will take about 30 seconds...
    echo.
    cd backend
    npm install
    cd ..
    echo.
    echo  [OK] Dependencies installed!
)

:: Create .env if missing
if not exist "backend\.env" (
    echo  Creating config file...
    (
        echo JWT_SECRET=soundforge_secret_%RANDOM%%RANDOM%%RANDOM%_change_this
        echo PORT=3001
        echo FRONTEND_URL=http://localhost:3001
    ) > backend\.env
    echo  [OK] Config file created
)

echo.
echo  Starting SoundForge server...
echo.
echo  ================================================
echo   Website:     http://localhost:3001
echo   Admin Panel: http://localhost:3001/admin.html
echo  ================================================
echo.
echo  Press Ctrl+C to stop the server
echo.

cd backend
node server.js
pause
