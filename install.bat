@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

set "PY=%CD%\.venv\Scripts\python.exe"
set "SF_DEST=%CD%\engine\stockfish.exe"
set "SF_URL=https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-windows-x86-64-universal.zip"
set "SF_ZIP=%TEMP%\stockfish-windows-x86-64-universal.zip"
set "SF_DIR=%TEMP%\stockfish-windows-x86-64-universal-extract"

echo [1/3] Создание виртуального окружения .venv...
if not exist "%PY%" (
    py -3 -m venv .venv 2>nul || python -m venv .venv
)
if not exist "%PY%" (
    echo Не удалось создать окружение. Установите Python 3.10+ и повторите запуск.
    pause
    exit /b 1
)

echo [2/3] Установка зависимостей из requirements.txt...
"%PY%" -m pip install --upgrade pip
if errorlevel 1 (
    echo Не удалось обновить pip. Проверьте подключение к интернету.
    pause
    exit /b 1
)
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo Не удалось установить зависимости из requirements.txt.
    pause
    exit /b 1
)

echo [3/3] Проверка движка Stockfish...
if not exist "%SF_DEST%" (
    if not exist "%CD%\engine" mkdir "%CD%\engine"
    echo Файл engine\stockfish.exe не найден - скачиваем Stockfish для Windows...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
        "$ErrorActionPreference = 'Stop';" ^
        "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12;" ^
        "$url = '%SF_URL%';" ^
        "$zip = '%SF_ZIP%';" ^
        "$extract = '%SF_DIR%';" ^
        "if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Recurse -Force };" ^
        "if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force };" ^
        "Write-Host 'Downloading Stockfish archive...';" ^
        "Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing;" ^
        "Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force;" ^
        "$exe = Get-ChildItem -LiteralPath $extract -Recurse -Filter 'stockfish*.exe' -File | Select-Object -First 1;" ^
        "if (-not $exe) { throw 'No stockfish*.exe found in archive' };" ^
        "$dest = '%SF_DEST%';" ^
        "$destDir = Split-Path -Parent $dest;" ^
        "if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null };" ^
        "Copy-Item -LiteralPath $exe.FullName -Destination $dest -Force;" ^
        "Remove-Item -LiteralPath $extract -Recurse -Force -ErrorAction SilentlyContinue;" ^
        "Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue;"
    if errorlevel 1 (
        echo Не удалось скачать или распаковать Stockfish.
        echo Скачайте архив вручную: https://github.com/official-stockfish/Stockfish/releases/latest
        echo Распакуйте его и положите бинарник как engine\stockfish.exe, затем повторите install.bat.
        pause
        exit /b 1
    )
    if not exist "%SF_DEST%" (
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
