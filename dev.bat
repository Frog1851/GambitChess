@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js / npm not found in PATH. Install Node.js and run install.bat first.
    exit /b 1
)

if not exist "node_modules\" (
    echo [ERROR] Dependencies are not installed. Run install.bat first.
    exit /b 1
)

if not exist "engine\stockfish.exe" (
    echo [WARN] engine\stockfish.exe not found. Run install.bat to download Stockfish.
)

echo [..] Starting GambitChess in development mode...
call npm run tauri dev
if errorlevel 1 (
    echo [ERROR] "npm run tauri dev" failed.
    exit /b 1
)
exit /b 0
