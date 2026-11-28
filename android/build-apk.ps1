param(
    [switch]$DebugBuild
)

$ErrorActionPreference = 'Stop'

$androidDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $androidDir
$tools = Join-Path $env:LOCALAPPDATA 'lumen-tools'

$jdk = Get-ChildItem (Join-Path $tools 'jdk17') -Directory -ErrorAction SilentlyContinue |
    Select-Object -First 1
if (-not $jdk) {
    throw "JDK 17 не найден в $tools\jdk17"
}

$gradle = Get-ChildItem $tools -Directory -Filter 'gradle-*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending |
    Select-Object -First 1
if (-not $gradle) {
    throw "Gradle не найден в $tools"
}

$env:JAVA_HOME = $jdk.FullName
$env:ANDROID_HOME = Join-Path $tools 'android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

$variant = if ($DebugBuild) { 'debug' } else { 'release' }
$task = if ($DebugBuild) { ':app:assembleDebug' } else { ':app:assembleRelease' }

Push-Location $androidDir
try {
    & (Join-Path $gradle.FullName 'bin\gradle.bat') $task --console=plain
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
} finally {
    Pop-Location
}

$apk = Join-Path $androidDir "app\build\outputs\apk\$variant\app-$variant.apk"
if (-not (Test-Path $apk)) {
    throw "APK не найден: $apk"
}

$outDir = Join-Path $repoRoot 'release\android'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$target = Join-Path $outDir 'Lumen-Mobile-0.1.0.apk'
Copy-Item $apk $target -Force

Write-Host ""
Write-Host "APK: $target"
Write-Host "Размер: $([math]::Round((Get-Item $target).Length / 1MB, 1)) МБ"
