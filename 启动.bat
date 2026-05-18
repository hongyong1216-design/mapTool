@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules" (
  echo 首次运行，正在安装依赖（仅一次）...
  call npm install
  if errorlevel 1 (
    echo.
    echo 依赖安装失败，请检查是否已安装 Node.js
    pause
    exit /b 1
  )
)

echo 启动开发服务器...
call npm run dev
pause
