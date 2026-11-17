@echo off
chcp 65001 >nul
title 安装开机自启 - 项目工作台
cd /d "%~dp0"

echo.
echo   这一步会把「项目工作台」注册到当前用户的开机启动项
echo   （HKCU\Software\Microsoft\Windows\CurrentVersion\Run），
echo   开机后由 wscript 静默拉起服务，不弹窗、不需要管理员权限。
echo.

if not exist "%~dp0autostart.vbs" (
  echo   缺少 autostart.vbs，安装中止。
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo   没找到 Node.js。请先安装 Node.js 18 或更高版本：https://nodejs.org/
  pause
  exit /b 1
)

reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "ProjectWorkbench" /t REG_SZ /d "wscript.exe \"%~dp0autostart.vbs\"" /f >nul
if errorlevel 1 (
  echo   注册失败，请检查权限。
  pause
  exit /b 1
)

echo   已注册开机自启。
echo   现在立刻启动一次…
start "" wscript.exe "%~dp0autostart.vbs"
timeout /t 2 >nul
start "" http://localhost:8787/

echo.
echo   以后开机就会自动运行，浏览器打开 http://localhost:8787/ 即可。
echo   取消自启请运行 uninstall-autostart.bat。
echo.
pause
