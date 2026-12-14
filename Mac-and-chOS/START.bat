@echo off
rem Double-click this file on Windows to open Mac-and-chOS.
rem Finds Bun/Node even when they are not on PATH yet.
setlocal
cd /d "%~dp0"
title Mac-and-chOS
echo Mac-and-chOS
echo.

set "BUN="
where bun >nul 2>nul && set "BUN=bun"
if not defined BUN if exist "%USERPROFILE%\.bun\bin\bun.exe" set "BUN=%USERPROFILE%\.bun\bin\bun.exe"

set "NODE="
where node >nul 2>nul && set "NODE=node"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

set "NPM="
where npm >nul 2>nul && set "NPM=npm"
if not defined NPM if exist "%ProgramFiles%\nodejs\npm.cmd" set "NPM=%ProgramFiles%\nodejs\npm.cmd"

rem The ZIP ships a prebuilt desktop (dist\), so with Node or Bun
rem present we can start immediately - no install or build needed.
if exist "dist\index.html" if defined NODE goto start_server
if exist "dist\index.html" if defined BUN goto start_server

if defined BUN goto build_with_bun
if defined NPM goto build_with_npm
goto need_bun

:build_with_bun
echo Installing desktop files (first time only, this can take a minute)...
call "%BUN%" install
if errorlevel 1 goto failed
if not exist "dist\index.html" (
  echo Building the desktop (first time only)...
  call "%BUN%" run build
  if errorlevel 1 goto failed
)
goto start_server

:build_with_npm
echo Installing desktop files (first time only, this can take a minute)...
call "%NPM%" install
if errorlevel 1 goto failed
if not exist "dist\index.html" (
  echo Building the desktop (first time only)...
  call "%NPM%" run build
  if errorlevel 1 goto failed
)
goto start_server

:need_bun
echo This desktop needs Bun (free) to run, and it is not installed for
echo this Windows user account yet (no Bun, Node, or npm found).
echo.
set /p "REPLY=Press Enter and I will install Bun for you, then start Mac-and-chOS automatically. Or type n and press Enter to cancel: "
if /i "%REPLY%"=="n" goto cancelled
if /i "%REPLY%"=="no" goto cancelled
echo.
echo Installing Bun...
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm bun.sh/install.ps1 | iex"
if exist "%USERPROFILE%\.bun\bin\bun.exe" set "BUN=%USERPROFILE%\.bun\bin\bun.exe"
if not defined BUN (
  echo.
  echo Bun install did not finish. Check your internet connection, then
  echo double-click START.bat again.
  pause
  exit /b 1
)
echo.
echo Bun installed.
if exist "dist\index.html" goto start_server
goto build_with_bun

:cancelled
echo Cancelled.
pause
exit /b 1

:failed
echo.
echo Something went wrong above. Check your internet connection, then
echo double-click START.bat again.
pause
exit /b 1

:start_server
echo.
echo Starting the desktop. Your browser will open to http://127.0.0.1:5181/
echo Press Control + C in this window to stop.
start "" /min powershell -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:5181/'"
if defined NODE (
  "%NODE%" server.mjs
) else (
  "%BUN%" server.mjs
)
echo.
echo Mac-and-chOS stopped.
pause
