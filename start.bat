@echo off
chcp 936 >nul
title 项目工作台
cd /d "%~dp0"

rem WorkBuddy 等工具会给自己的终端注入 NODE_OPTIONS 沙箱 shim，
rem 它会拦住服务端清理数据库恢复文件，导致健康检查和备份报 safe-delete 错。
rem 双击启动时显式清掉，始终用干净环境跑服务。
set "NODE_OPTIONS="

rem 优先用系统 Node，避免 PATH 里排在前面的 WorkBuddy 内置 Node
set "NODE_EXE="
if exist "C:\Program Files\nodejs\node.exe" (
  set "NODE_EXE=C:\Program Files\nodejs\node.exe"
) else (
  for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
)
if not defined NODE_EXE (
  echo.
  echo   没找到 Node.js。请先安装 Node.js 18 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

rem 已在运行就先停掉，别让服务悄悄改用 8788，浏览器却还开着旧地址
set "OLD_PID="
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8787" ^| findstr "LISTENING"') do set "OLD_PID=%%a"
if defined OLD_PID (
  echo   发现旧服务 PID=%OLD_PID%，正在停止…
  taskkill /F /PID %OLD_PID% >nul 2>nul
)

echo.
echo   正在启动项目工作台服务…
echo   关闭这个窗口即停止服务；需要后台常驻请运行 install-autostart.bat
echo   启动地址：http://localhost:8787/
echo   局域网访问：服务启动后会列出同事可用的内网地址；别人打不开时
echo               双击 允许局域网访问.bat 放行防火墙（需要管理员权限）
echo.

"%NODE_EXE%" server\server.js --open
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo   服务启动失败，退出码 %RC%。请看上面的错误提示。
)
echo.
echo   服务已停止。
pause
