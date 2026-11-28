@echo off
chcp 65001 >nul
setlocal
rem Lumen — запуск production-сборки из репозитория на Windows.
rem Можно вызывать из консоли или использовать ярлык, созданный scripts\install.ps1.

set "APP_DIR=%~dp0.."
set "ELECTRON=%APP_DIR%\node_modules\electron\dist\electron.exe"

if not exist "%ELECTRON%" (
    echo Lumen: Electron не найден. Выполните: yarn install
    exit /b 1
)
if not exist "%APP_DIR%\dist\index.html" (
    echo Lumen: production-сборка не найдена. Выполните: yarn build
    exit /b 1
)
if not exist "%APP_DIR%\dist-electron\main.cjs" (
    echo Lumen: main-процесс не собран. Выполните: yarn build
    exit /b 1
)

start "" "%ELECTRON%" "%APP_DIR%" %*
