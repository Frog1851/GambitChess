@echo off
setlocal EnableExtensions
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Virtual environment .venv not found. Run install.bat or create it manually.
    pause
    exit /b 1
)

".venv\Scripts\python.exe" "main.py" %*
if errorlevel 1 pause
exit /b %errorlevel%
