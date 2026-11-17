@echo off
chcp 65001 >nul
title 项目工作台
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
echo   正在启动项目工作台服务…
echo   关闭这个窗口即停止服务；需要后台常驻请运行 install-autostart.bat
echo.

node server\server.js --open
echo.
echo   服务已停止。
pause
