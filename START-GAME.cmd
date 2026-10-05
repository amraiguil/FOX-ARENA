@echo off
setlocal
cd /d "%~dp0"
title THE FOX ARENA - Local Game Server
set "RIVALS_NODE="
for /f "delims=" %%N in ('where node.exe 2^>nul') do if not defined RIVALS_NODE set "RIVALS_NODE=%%N"
if not defined RIVALS_NODE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "RIVALS_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not defined RIVALS_NODE if exist "%ProgramFiles%\nodejs\node.exe" set "RIVALS_NODE=%ProgramFiles%\nodejs\node.exe"
if not defined RIVALS_NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "RIVALS_NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined RIVALS_NODE (
  echo Node.js is needed to start the local game server.
  echo Install a current Node.js LTS release from https://nodejs.org/
  echo Then double-click START-GAME.cmd again.
  pause
  exit /b 1
)
"%RIVALS_NODE%" "%~dp0scripts\launch.cjs"
if errorlevel 1 (
  echo.
  echo The game could not start. See the message above and README.md.
  pause
)
endlocal
