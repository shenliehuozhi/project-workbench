@echo off
chcp 936 >nul
setlocal enabledelayedexpansion
title 允许局域网访问 - 项目工作台
cd /d "%~dp0"

rem 需要管理员权限：不是管理员就用 UAC 重新拉起自己
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo   需要管理员权限，正在请求提权，请在弹出的窗口里点「是」…
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "RULE=项目工作台 局域网访问"
rem 服务默认 8787，被占用时会往后找，最多 10 个，所以一次放行一段
set "PORTS=8787-8797"

echo.
echo   ============================================
echo    项目工作台 · 允许局域网访问
echo   ============================================
echo.

echo   正在添加防火墙入站规则（TCP %PORTS%）…
netsh advfirewall firewall delete rule name="%RULE%" >nul 2>&1
netsh advfirewall firewall add rule name="%RULE%" dir=in action=allow protocol=TCP localport=%PORTS% profile=any description="项目工作台：允许同一局域网内的手机/电脑访问" >nul
if errorlevel 1 (
  echo.
  echo   [失败] 规则没加上。请确认是用管理员身份运行的。
  echo.
  pause
  exit /b 1
)
echo   [完成] 已放行 %PORTS% 端口。
echo.
echo   说明：这条规则对所有网络类型生效。Windows 常把家用 / 公司 Wi-Fi 判成
echo   「公用网络」，只放行「专用网络」的话同事那边还是连不上，所以这里一次放行。
echo.
echo   安全提醒：
echo     - 工作台本身要求登录，别人没有账号密码进不去；
echo     - 但把笔记本带到咖啡馆 / 酒店等不受信任的网络时，建议双击
echo       撤销局域网放行.bat 先收回权限，回自己网络再放行。
echo.

rem 顺便确认服务在跑
set "RUNNING="
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8787" ^| findstr "LISTENING"') do if not defined RUNNING set "RUNNING=1"
if not defined RUNNING (
  echo   提示：服务现在没在运行。先双击 start.bat 启动，再回来看地址。
  echo.
) else (
  echo   服务正在运行。把地址发给同事时，优先用 start.bat 窗口里标着
  echo   「← 同一网络下的同事用这个」的那一条，端口以窗口显示为准。
  echo.
  echo   候选地址（启动窗口里标「← 同一网络下的同事用这个」的那条最准）：
  powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' -and $_.InterfaceAlias -notmatch 'VMware|VirtualBox|vEthernet|Loopback' } | ForEach-Object { '      http://' + $_.IPAddress + ':8787/' }"
  echo.
  echo   ^(只列私网地址；和同事不在同一网段的那条他连不上）
  echo.
)

echo   同事还是打不开？依次检查：
echo     - 是不是在同一个网络（同一个 Wi-Fi，或同一台交换机下）
echo     - 用了上面哪个地址：多个网卡时逐个试，优先和对方同网段的那条
echo     - 防火墙里有没有勾选「阻止所有传入连接」（控制面板 ^> Windows Defender 防火墙）
echo     - 公司网络可能禁止设备互访，换手机热点试一下就能判断
echo.
echo   想收回权限：双击 撤销局域网放行.bat
echo.
pause
