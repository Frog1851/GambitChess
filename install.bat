@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

echo [1/3] Создание виртуального окружения .venv...
if not exist ".venv\Scripts\python.exe" (
    py -3 -m venv .venv 2>nul || python -m venv .venv
)
if not exist ".venv\Scripts\python.exe" (
    echo Не удалось создать окружение. Установите Python 3.10+ и повторите запуск.
    pause
    exit /b 1
)

echo [2/3] Установка зависимостей из requirements.txt...
".venv\Scripts\python.exe" -m pip install --upgrade pip
if errorlevel 1 (
    echo Не удалось обновить pip. Проверьте подключение к интернету.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
    echo Не удалось установить зависимости из requirements.txt.
    pause
    exit /b 1
)

echo [3/3] Проверка движка Stockfish...
if not exist "engine\stockfish.exe" (
    if not exist "engine" mkdir "engine"
    echo Файл engine\stockfish.exe не найден — скачиваем актуальный Stockfish для Windows...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
        "$ErrorActionPreference = 'Stop';" ^
        "$url = 'https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-windows-x86-64-universal.zip';" ^
        "$zip = Join-Path $env:TEMP 'stockfish-windows-x86-64-universal.zip';" ^
        "$extract = Join-Path $env:TEMP 'stockfish-windows-universal-extract';" ^
        "if (Test-Path $extract) { Remove-Item -Recurse -Force $extract };" ^
        "Write-Host 'Downloading Stockfish archive...';" ^
        "Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing;" ^
        "Expand-Archive -Path $zip -DestinationPath $extract -Force;" ^
        "$exe = Get-ChildItem -Path $extract -Recurse -Filter 'stockfish*.exe' | Select-Object -First 1;" ^
        "if (-not $exe) { throw 'No stockfish*.exe found in archive' };" ^
        "$dest = Join-Path (Get-Location).Path 'engine\stockfish.exe';" ^
        "Copy-Item -Force $exe.FullName $dest;" ^
        "Remove-Item -Recurse -Force $extract -ErrorAction SilentlyContinue;"
    if errorlevel 1 (
        echo Не удалось скачать или распаковать Stockfish.
        echo Скачайте архив вручную: https://github.com/official-stockfish/Stockfish/releases/latest
        echo Распакуйте его и положите бинарник как engine\stockfish.exe, затем повторите install.bat.
        pause
        exit /b 1
    )
    if not exist "engine\stockfish.exe" (
        echo Не удалось найти engine\stockfish.exe после распаковки архива.
        pause
        exit /b 1
    )
    echo Stockfish установлен в engine\stockfish.exe.
) else (
    echo engine\stockfish.exe уже на месте.
)

echo.
echo Готово! Запускайте приложение через run.bat.
pause
exit /b 0
