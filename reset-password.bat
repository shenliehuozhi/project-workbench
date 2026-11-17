@echo off
chcp 65001 >nul
title 重置项目工作台密码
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
echo     重置登录密码（不需要登录，也不用手动改文件）
echo   ============================================
echo.
echo   现有账号：
node tools\reset-password.cjs
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)

set "WHO="
set /p WHO=  要重置哪个账号？直接回车退出：

if "%WHO%"=="" (
  echo.
  exit /b 0
)

echo.
set "NEWPW="
set /p NEWPW=  新密码（至少 6 位，直接回车则随机生成）：

if "%NEWPW%"=="" (
  node tools\reset-password.cjs "%WHO%"
) else (
  node tools\reset-password.cjs "%WHO%" "%NEWPW%"
)

echo.
pause
