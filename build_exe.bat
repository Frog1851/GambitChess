@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

set "ROOT=%CD%"
set "PY=%ROOT%\.venv\Scripts\python.exe"
set "PAUSE_AT_END=1"
if /I "%~1"=="nopause" set "PAUSE_AT_END=0"

if not exist "%PY%" (
    echo [ERROR] Virtual environment .venv not found.
    echo Run install.bat first, then build_exe.bat again.
    if "%PAUSE_AT_END%"=="1" pause
    exit /b 1
)

echo [1/4] Checking PyInstaller...
"%PY%" -m PyInstaller --version >nul 2>&1
if errorlevel 1 (
    echo PyInstaller is not installed - installing into .venv...
    "%PY%" -m pip install --upgrade pyinstaller
    if errorlevel 1 (
        echo [ERROR] Failed to install PyInstaller.
        if "%PAUSE_AT_END%"=="1" pause
        exit /b 1
    )
)

echo [2/4] Generating application icon assets\icon.ico...
"%PY%" "%ROOT%\tools\make_icon.py" "%ROOT%\assets\icon.ico"
if errorlevel 1 (
    echo [ERROR] Failed to generate application icon.
    if "%PAUSE_AT_END%"=="1" pause
    exit /b 1
)

if not exist "%ROOT%\engine\stockfish.exe" (
    echo [ERROR] engine\stockfish.exe not found - it is required for the game.
    if "%PAUSE_AT_END%"=="1" pause
    exit /b 1
)

echo [3/4] Building dist\GambitChess.exe with PyInstaller (--onefile --windowed)...
rem --specpath is the project root so the relative --icon=assets/icon.ico path resolves.
"%PY%" -m PyInstaller --noconfirm --clean --onefile --windowed ^
    --name "GambitChess" ^
    --icon=assets/icon.ico ^
    --paths "%ROOT%" ^
    --add-data "%ROOT%\assets;assets" ^
    --add-data "%ROOT%\assets\badges;assets\badges" ^
    --add-data "%ROOT%\pieces;pieces" ^
    --add-data "%ROOT%\boards;boards" ^
    --add-data "%ROOT%\engine\Stockfish-LICENSE.txt;engine" ^
    --add-binary "%ROOT%\engine\stockfish.exe;engine" ^
    --hidden-import "chess.engine" ^
    --hidden-import "chess.svg" ^
    --hidden-import "chess.pgn" ^
    --hidden-import "PyQt6.QtSvg" ^
    --hidden-import "PyQt6.QtMultimedia" ^
    --distpath "%ROOT%\dist" ^
    --workpath "%ROOT%\build\pyinstaller" ^
    --specpath "%ROOT%" ^
    "%ROOT%\main.py"
if errorlevel 1 (
    echo [ERROR] PyInstaller build failed.
    if "%PAUSE_AT_END%"=="1" pause
    exit /b 1
)

echo [4/4] Done: "%ROOT%\dist\GambitChess.exe"
if not exist "%ROOT%\dist\GambitChess.exe" (
    echo [ERROR] dist\GambitChess.exe was not created.
    if "%PAUSE_AT_END%"=="1" pause
    exit /b 1
)
for %%F in ("%ROOT%\dist\GambitChess.exe") do echo Size: %%~zF bytes
echo Run build_exe.bat again to rebuild after future changes.
if "%PAUSE_AT_END%"=="1" pause
exit /b 0
