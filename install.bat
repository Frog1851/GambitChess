@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

echo ============================================================
echo   GambitChess v2.0 - Windows setup from source
echo ============================================================
echo.

set "HAS_ERROR=0"

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo         Install Node.js 20 LTS or newer: https://nodejs.org/
    set "HAS_ERROR=1"
) else (
    for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VERSION=%%v"
    echo [OK] Node.js !NODE_VERSION!
)

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] npm is not available in PATH.
    set "HAS_ERROR=1"
)

where cargo >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Rust toolchain is not installed or not in PATH.
    echo         Install Rust via rustup: https://rustup.rs/
    echo         On Windows also install "Desktop development with C++" from Visual Studio Build Tools.
    set "HAS_ERROR=1"
) else (
    for /f "delims=" %%v in ('cargo --version 2^>nul') do set "CARGO_VERSION=%%v"
    echo [OK] !CARGO_VERSION!
)

where rustc >nul 2>nul
if errorlevel 1 (
    echo [ERROR] rustc is not installed or not in PATH. Install Rust via rustup: https://rustup.rs/
    set "HAS_ERROR=1"
)

if "!HAS_ERROR!"=="1" (
    echo.
    echo Setup stopped: install the missing tools and run install.bat again.
    exit /b 1
)

echo.
echo [1/2] Installing npm dependencies...
call npm install
if errorlevel 1 (
    echo [ERROR] npm install failed.
    exit /b 1
)
echo [OK] npm dependencies installed.

echo.
echo [2/2] Checking Stockfish engine...
if exist "engine\stockfish.exe" (
    echo [OK] engine\stockfish.exe already exists.
    goto :success
)

if not exist "engine" mkdir "engine"
echo [..] engine\stockfish.exe not found. Downloading latest Stockfish release...
echo      Source: https://github.com/official-stockfish/Stockfish/releases
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}; $headers = @{ 'User-Agent' = 'GambitChess-Setup' }; $url = $null; try { $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/official-stockfish/Stockfish/releases/latest' -Headers $headers -TimeoutSec 60; $asset = $rel.assets | Where-Object { $_.name -eq 'stockfish-windows-x86-64-universal.zip' } | Select-Object -First 1; if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -match 'windows.*x86-64.*\.zip$' } | Select-Object -First 1 }; if ($asset) { $url = $asset.browser_download_url } } catch { Write-Host ('[WARN] GitHub API unavailable: ' + $_.Exception.Message) }; if (-not $url) { $url = 'https://github.com/official-stockfish/Stockfish/releases/latest/download/stockfish-windows-x86-64-universal.zip' }; Write-Host ('[..] Downloading ' + $url); $zip = Join-Path $env:TEMP 'gambit-stockfish.zip'; $dir = Join-Path $env:TEMP ('gambit-stockfish-' + [Guid]::NewGuid().ToString('N')); try { Invoke-WebRequest -Uri $url -OutFile $zip -Headers $headers -UseBasicParsing -TimeoutSec 900; Expand-Archive -LiteralPath $zip -DestinationPath $dir -Force; $exes = @(Get-ChildItem -LiteralPath $dir -Recurse -Filter '*.exe'); if ($exes.Count -eq 0) { throw 'No .exe file found inside the archive.' }; $exe = $exes | Sort-Object Length -Descending | Select-Object -First 1; $dest = Join-Path (Get-Location) 'engine\stockfish.exe'; Copy-Item -LiteralPath $exe.FullName -Destination $dest -Force; Write-Host ('[OK] Extracted ' + $exe.Name + ' (' + [math]::Round($exe.Length / 1MB, 1) + ' MB)') } finally { if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }; if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue } }"
if errorlevel 1 (
    echo [ERROR] Failed to download or extract Stockfish.
    echo         Download it manually from https://github.com/official-stockfish/Stockfish/releases
    echo         and place stockfish.exe at engine\stockfish.exe
    exit /b 1
)

if not exist "engine\stockfish.exe" (
    echo [ERROR] engine\stockfish.exe was not created.
    exit /b 1
)
echo [OK] Stockfish is ready: engine\stockfish.exe

:success
echo.
echo ============================================================
echo   Setup complete.
echo   Run dev.bat to start the app in development mode
echo   or build.bat to build the installer and portable folder.
echo ============================================================
exit /b 0
