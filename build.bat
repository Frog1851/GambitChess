@echo off
setlocal EnableExtensions EnableDelayedExpansion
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
    echo [ERROR] engine\stockfish.exe not found. Run install.bat first.
    exit /b 1
)

echo [..] Building GambitChess (release)...
call npm run tauri build
if errorlevel 1 (
    echo [ERROR] "npm run tauri build" failed.
    exit /b 1
)

set "RELEASE_DIR=release"
if not exist "%RELEASE_DIR%" mkdir "%RELEASE_DIR%"

set "SETUP_FILE="
set "SETUP_NAME="
for %%F in ("src-tauri\target\release\bundle\nsis\GambitChess_*-setup.exe") do (
    set "SETUP_FILE=%%~fF"
    set "SETUP_NAME=%%~nxF"
)
if not defined SETUP_FILE (
    echo [ERROR] NSIS installer *-setup.exe was not found in src-tauri\target\release\bundle\nsis
    exit /b 1
)
copy /y "!SETUP_FILE!" "%RELEASE_DIR%\" >nul
if errorlevel 1 (
    echo [ERROR] Failed to copy installer to %RELEASE_DIR%.
    exit /b 1
)
echo [OK] Installer copied: %RELEASE_DIR%\!SETUP_NAME!

set "RELEASE_EXE=src-tauri\target\release\gambitchess.exe"
if not exist "!RELEASE_EXE!" (
    echo [ERROR] Release executable was not found: !RELEASE_EXE!
    exit /b 1
)

if not exist "portable" mkdir "portable"
copy /y "!RELEASE_EXE!" "portable\GambitChess.exe" >nul
if errorlevel 1 (
    echo [ERROR] Failed to update portable\GambitChess.exe.
    exit /b 1
)
if not exist "portable\engine" mkdir "portable\engine"
copy /y "engine\stockfish.exe" "portable\engine\stockfish.exe" >nul
if errorlevel 1 (
    echo [ERROR] Failed to copy Stockfish into portable\engine.
    exit /b 1
)

if exist "%RELEASE_DIR%\portable" rmdir /s /q "%RELEASE_DIR%\portable"
xcopy "portable" "%RELEASE_DIR%\portable\" /E /I /Y /Q >nul
if errorlevel 1 (
    echo [ERROR] Failed to copy portable folder to %RELEASE_DIR%.
    exit /b 1
)

echo.
echo ============================================================
echo   Build complete.
echo   Installer: %RELEASE_DIR%\!SETUP_NAME!
echo   Portable:  %RELEASE_DIR%\portable\
echo ============================================================
exit /b 0
