@echo off
chcp 65001 >nul
title 登录保护开关 - 项目工作台
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   没找到 Node.js。请先安装 Node.js 18 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

echo.
echo   ============================================
echo     打开页面要不要输密码
echo   ============================================
echo.

node tools\login-guard.cjs
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)

set "WHAT="
set /p WHAT=  输入 on 打开登录保护 / off 关闭（直接回车退出）：

if "%WHAT%"=="" (
  echo.
  exit /b 0
)

echo.
node tools\login-guard.cjs "%WHAT%"
echo.
pause
