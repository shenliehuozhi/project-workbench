@echo off
chcp 936 >nul
title 撤销局域网放行 - 项目工作台
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo   需要管理员权限，正在请求提权，请在弹出的窗口里点「是」…
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "RULE=项目工作台 局域网访问"

echo.
echo   正在删除防火墙规则「%RULE%」…
netsh advfirewall firewall delete rule name="%RULE%" >nul 2>&1
if errorlevel 1 (
  echo   没找到这条规则，可能本来就没放行过。
) else (
  echo   [完成] 已撤销。同事将无法再从局域网打开工作台。
)
echo.
pause
