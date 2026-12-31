@echo off
rem Double-click to start Trackspend on Windows.
setlocal
title Trackspend
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Trackspend needs Node.js 22 or newer, which is not installed.
  echo Download the LTS version from https://nodejs.org, install it, then start again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo Trackspend needs Node.js 22 or newer. Your version is older.
  echo Download the LTS version from https://nodejs.org, install it, then start again.
  pause
  exit /b 1
)

node scripts\launch.mjs
if errorlevel 1 pause
