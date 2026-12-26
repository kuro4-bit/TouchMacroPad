@echo off
setlocal
title Touch Macro Pad - Mau danh thuc tu Sleep
chcp 65001 >nul

pushd "%~dp0"
if errorlevel 1 (
    echo Không mở được thư mục Touch Macro Pad.
    pause
    exit /b 1
)

node.exe "android\prepare-wake.mjs" "Wi-Fi 4"
if errorlevel 1 goto failed

powercfg.exe /deviceenablewake "TP-Link Wireless USB Adapter"
if errorlevel 1 (
    echo Hãy nhấp phải file này và chọn Run as administrator.
    goto failed
)
powercfg.exe /devicequery wake_armed | findstr.exe /I /X /L /C:"TP-Link Wireless USB Adapter" >nul
if errorlevel 1 (
    echo Windows chưa đưa adapter Wi-Fi TP-Link vào danh sách thiết bị được phép đánh thức.
    goto failed
)
echo Windows đã cho phép adapter Wi-Fi TP-Link đánh thức PC.
echo Dùng android\generated\Mo-may-Touch-Macro-Pad.mjs trên Android để thử khi PC đang Sleep.
pause
popd
exit /b 0

:failed
pause
popd
exit /b 1
