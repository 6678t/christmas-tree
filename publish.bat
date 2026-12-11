@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ===== 把 photos/ 里的新照片发布到线上 =====
echo.
git add photos photos.json
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "add photos"
  echo.
  echo  已提交，正在推送...
  git push
) else (
  echo  没有新照片需要发布。
  git push
)
echo.
echo  完成。等 30 秒左右，刷新线上地址就能看到：
echo  https://6678t.github.io/christmas-tree/
echo.
pause
