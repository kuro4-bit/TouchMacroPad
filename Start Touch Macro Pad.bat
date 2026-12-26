@echo off
setlocal
title Touch Macro Pad
chcp 65001 >nul

pushd "%~dp0"
if errorlevel 1 (
    echo Không mở được thư mục Touch Macro Pad.
    pause
    exit /b 1
)

where node.exe >nul 2>&1
if errorlevel 1 (
    echo Cần cài Node.js 22 trở lên để chạy Touch Macro Pad.
    goto failed
)

if not exist "node_modules\ws\package.json" goto install
if not exist "node_modules\qrcode-generator\package.json" goto install
goto run

:install
echo Đang cài thư viện cho Touch Macro Pad...
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto failed

:run
node.exe server.mjs
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Touch Macro Pad đã dừng. Xem thông báo phía trên.
pause
popd
exit /b 1
