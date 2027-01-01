@echo off
setlocal EnableExtensions
cd /d "%~dp0"

if not exist ".venv\Scripts\pythonw.exe" (
    echo Virtual environment .venv not found. Run install.bat or create it manually.
    pause
    exit /b 1
)

start "" ".venv\Scripts\pythonw.exe" "main.py" %*
exit /b 0
