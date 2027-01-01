@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo Не найдено виртуальное окружение .venv. Запустите install.bat или создайте окружение вручную.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" "main.py" %*
if errorlevel 1 pause
