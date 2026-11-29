@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 裘韵皮草 FurMall - 服务运行中

set "PY=C:\Users\jackw\.workbuddy\binaries\python\versions\3.13.12\python.exe"
set "VENV=C:\Users\jackw\.workbuddy\binaries\python\envs\default"
set "PORTNO=8000"

if not defined SystemRoot set "SystemRoot=C:\Windows"
set "SYS=%SystemRoot%\System32"

echo ============================================================
echo    裘韵皮草 FurMall  启动脚本
echo ============================================================
echo.
if exist "%VENV%\Scripts\python.exe" goto venv_ok
echo [1/4] 未检测到运行环境，正在创建（首次运行需要 1-2 分钟）...
if exist "%PY%" goto do_venv
set "PY=python"
:do_venv
"%PY%" -m venv "%VENV%"
if errorlevel 1 goto fail_venv
"%VENV%\Scripts\python.exe" -m pip install --upgrade pip -q
"%VENV%\Scripts\python.exe" -m pip install -r requirements.txt -q
goto db_check
:venv_ok
echo [1/4] 运行环境已就绪

:db_check
echo [2/4] 检查数据库...
if exist "data\shop.db" goto db_ok
"%VENV%\Scripts\python.exe" db.py
goto port_check
:db_ok
echo       数据库已存在，保留现有数据

:port_check
echo [3/4] 检查端口 %PORTNO% ...
"%SYS%\netstat.exe" -ano | "%SYS%\findstr.exe" ":%PORTNO%" | "%SYS%\findstr.exe" "LISTENING" >nul 2>nul
if errorlevel 1 goto start_server
echo.
echo   [提示] 端口 %PORTNO% 已被占用，服务可能已经在运行了。
echo          现在为你打开浏览器，若页面能正常访问则无需重复启动。
echo          若要重启服务，请先关掉之前那个运行窗口。
echo.
start "" "http://127.0.0.1:%PORTNO%/"
echo 按任意键关闭本窗口...
pause >nul
exit /b 0

:start_server
echo [4/4] 启动服务...
echo.
echo ------------------------------------------------------------
echo    前台地址:  http://127.0.0.1:%PORTNO%/
echo    管理后台:  http://127.0.0.1:%PORTNO%/admin.html
echo    管理员:    admin / admin123
echo    普通会员:  vip_user / 123456
echo.
echo    请保持本窗口开启，按 Ctrl+C 可停止服务。
echo ------------------------------------------------------------
echo.
start /b "" cmd /c "%SYS%\ping.exe -n 4 127.0.0.1 >nul & start http://127.0.0.1:%PORTNO%/"
set "PORT=%PORTNO%"
"%VENV%\Scripts\python.exe" server.py
echo.
echo 服务已停止。
echo 按任意键关闭本窗口...
pause >nul
exit /b 0

:fail_venv
echo.
echo   [错误] 运行环境创建失败。
echo          请确认本机已安装 Python 3.10 以上版本，并勾选加入 PATH。
echo          下载地址: https://www.python.org/downloads/
echo.
echo 按任意键关闭本窗口...
pause >nul
exit /b 1
