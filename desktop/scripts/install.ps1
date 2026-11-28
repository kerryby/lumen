param(
    [switch]$NoDesktop,
    [switch]$NoStartMenu
)

$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$icon = Join-Path $root 'build\icon.ico'

if (-not (Test-Path $electron)) {
    throw "Electron не найден: $electron`nСначала выполните: yarn install"
}
if (-not (Test-Path (Join-Path $root 'dist\index.html')) -or
    -not (Test-Path (Join-Path $root 'dist-electron\main.cjs'))) {
    throw "Сборка не найдена в $root`nСначала выполните: yarn build"
}
if (-not (Test-Path $icon)) {
    & (Join-Path $PSScriptRoot 'make-icon.ps1')
}

$shell = New-Object -ComObject WScript.Shell

function New-LumenShortcut {
    param([string]$Path)
    $shortcut = $shell.CreateShortcut($Path)
    $shortcut.TargetPath = $electron
    $shortcut.Arguments = '"' + $root + '"'
    $shortcut.WorkingDirectory = $root
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Description = 'Lumen — музыкальный плеер'
    $shortcut.Save()
    Write-Host "Ярлык: $Path"
}

if (-not $NoDesktop) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    if ($desktop) {
        New-LumenShortcut (Join-Path $desktop 'Lumen.lnk')
    }
}

if (-not $NoStartMenu) {
    $programs = [Environment]::GetFolderPath('Programs')
    if ($programs) {
        New-LumenShortcut (Join-Path $programs 'Lumen.lnk')
    }
}

Write-Host ''
Write-Host 'Готово. Lumen запускается ярлыком с рабочего стола или из меню «Пуск».'
Write-Host "Репозиторий: $root"
