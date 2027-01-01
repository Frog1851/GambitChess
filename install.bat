@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PY=%CD%\.venv\Scripts\python.exe"
set "SF_DEST=%CD%\engine\stockfish.exe"
set "SF_URL=https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-windows-x86-64-universal.zip"
set "SF_ZIP=%TEMP%\stockfish-windows-x86-64-universal.zip"
set "SF_DIR=%TEMP%\stockfish-windows-x86-64-universal-extract"

echo [1/3] Creating Python virtual environment .venv...
if not exist "%PY%" (
    py -3 -m venv .venv 2>nul
)
if not exist "%PY%" (
    python -m venv .venv 2>nul
)
if not exist "%PY%" (
    python3 -m venv .venv 2>nul
)
if not exist "%PY%" (
    for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do (
        if not exist "%PY%" if exist "%%~D\python.exe" "%%~D\python.exe" -m venv .venv 2>nul
    )
)
if not exist "%PY%" (
    for /d %%D in ("%ProgramFiles%\Python3*") do (
        if not exist "%PY%" if exist "%%~D\python.exe" "%%~D\python.exe" -m venv .venv 2>nul
    )
)
if not exist "%PY%" (
    for /d %%D in ("C:\Python3*") do (
        if not exist "%PY%" if exist "%%~D\python.exe" "%%~D\python.exe" -m venv .venv 2>nul
    )
)
if not exist "%PY%" (
    echo Failed to create the virtual environment. Install Python 3.10+ and try again.
    pause
    exit /b 1
)

echo [2/3] Installing dependencies from requirements.txt...
"%PY%" -m pip install --upgrade pip
if errorlevel 1 (
    echo Failed to upgrade pip. Check your internet connection.
    pause
    exit /b 1
)
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo Failed to install dependencies from requirements.txt.
    pause
    exit /b 1
)

echo [3/3] Checking Stockfish engine...
if not exist "%SF_DEST%" (
    if not exist "%CD%\engine" mkdir "%CD%\engine"
    echo engine\stockfish.exe not found - downloading Stockfish for Windows...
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
        echo Failed to download or extract Stockfish.
        echo Download the archive manually: https://github.com/official-stockfish/Stockfish/releases/latest
        echo Extract it and save the engine binary as engine\stockfish.exe, then run install.bat again.
        pause
        exit /b 1
    )
    if not exist "%SF_DEST%" (
        echo Failed to locate engine\stockfish.exe after extracting the archive.
        pause
        exit /b 1
    )
    echo Stockfish installed to engine\stockfish.exe.
) else (
    echo engine\stockfish.exe is already present.
)

echo.
echo Done! Start the application with run.bat.
pause
exit /b 0
