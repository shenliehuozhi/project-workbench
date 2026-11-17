@echo off
chcp 65001 >nul
title 取消开机自启 - 项目工作台

echo.
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "ProjectWorkbench" /f >nul 2>nul
if errorlevel 1 (
  echo   没有找到自启项，可能之前就没装过。
) else (
  echo   已取消开机自启。下次开机不会再启动服务。
)
echo.
echo   注意：当前正在运行的服务不会因此停止，需要停止请运行 stop.bat。
echo.
pause
