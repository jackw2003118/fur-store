# -*- coding: utf-8 -*-
"""生成 Windows 批处理启动脚本。

编码方案：UTF-8 **不带 BOM** + 第 2 行 chcp 65001。实测对比结论：

  方案                       中文解码  goto 分支  echo off 生效  编辑器可读
  A. UTF-8 无 BOM + chcp 65001   正常      正常       正常         可读   ← 采用
  B. UTF-8 带 BOM                正常      正常       可能失效     可读
  C. GBK（无 chcp）              正常      正常       正常         乱码

关键点：
- 必须用 CRLF 换行。LF-only 会让 cmd.exe 的 if/else 括号块解析错乱，行首字符被吞。
- 不用 BOM：带 BOM 时首行会变成「\\ufeff@echo off」导致 echo off 失效，命令被逐条回显。
- `chcp 65001` 必须紧跟 `@echo off`，且**排在任何含中文的行之前**——
  cmd 是按当前代码页逐行读取批处理文件的，切了代码页后面的中文才能正确解析。
- 结构上全部用 goto 标签，回避批处理最脆弱的括号嵌套语法。
"""

content = r'''@echo off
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
'''

TARGET = "\u542f\u52a8.bat"

with open(TARGET, "w", encoding="utf-8", newline="\r\n") as f:
    f.write(content)

raw = open(TARGET, "rb").read()
crlf = raw.count(b"\r\n")
bare_lf = raw.count(b"\n") - crlf
lines = raw.decode("utf-8").split("\r\n")

print("写入文件   :", TARGET)
print("字节数     :", len(raw))
print("CRLF 行    :", crlf)
print("裸 LF      :", bare_lf)
print("含 BOM     :", raw[:3] == b"\xef\xbb\xbf", "(必须为 False)")
print("首行       :", lines[0])
print("第 2 行    :", lines[1], "(必须紧跟 chcp)")

# chcp 必须排在任何含中文的行之前，否则后续中文仍会按旧代码页解析
first_cjk = next((i for i, s in enumerate(lines) if any("\u4e00" <= c <= "\u9fff" for c in s)), -1)
chcp_at = next((i for i, s in enumerate(lines) if s.strip().startswith("chcp")), -1)
print("chcp 行号  :", chcp_at + 1)
print("首个中文行 :", first_cjk + 1)
print("顺序正确   :", 0 <= chcp_at < first_cjk)
