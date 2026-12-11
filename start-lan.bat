@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ===== 局域网模式：手机也能看 =====
echo  1) 手机和这台电脑连同一个 Wi-Fi
echo  2) 下面会打印 3 个 http://192.168.x.x:5173 地址，在手机浏览器里打开
echo  3) Windows 防火墙弹窗时，勾选「专用网络」并允许
echo  4) 看完按 Ctrl+C 关闭；这个窗口关掉服务就停了
echo.
set LAN=1
node server.js
pause
