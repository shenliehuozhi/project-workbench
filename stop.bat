@echo off
chcp 65001 >nul
title 停止服务 - 项目工作台

echo.
echo   正在查找监听 8787 端口的服务进程…
set FOUND=0
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8787" ^| findstr "LISTENING"') do (
  echo   结束进程 PID=%%a
  taskkill /F /PID %%a >nul 2>nul
  set FOUND=1
)
if "%FOUND%"=="0" (
  echo   没有找到正在运行的服务。
) else (
  echo   服务已停止。
)
echo.
pause
