param(
    [switch]$SkipYtDlp,
    [switch]$SkipFfmpeg,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$bin = Join-Path $env:LOCALAPPDATA 'Lumen\bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null

function Get-File {
    param([string]$Uri, [string]$Destination)
    Write-Host "Скачиваем $Uri"
    Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $Destination
}

if (-not $SkipYtDlp) {
    $ytdlp = Join-Path $bin 'yt-dlp.exe'
    if ($Force -or -not (Test-Path $ytdlp)) {
        Get-File 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' $ytdlp
    } else {
        Write-Host "yt-dlp уже установлен: $ytdlp"
    }
    $version = & $ytdlp --version
    if ($LASTEXITCODE -ne 0) {
        throw 'yt-dlp скачан, но не запускается. Проверьте антивирус.'
    }
    Write-Host "yt-dlp $version"
}

if (-not $SkipFfmpeg) {
    $ffmpeg = Join-Path $bin 'ffmpeg.exe'
    if ($Force -or -not (Test-Path $ffmpeg)) {
        $zip = Join-Path $env:TEMP 'lumen-ffmpeg.zip'
        $extract = Join-Path $env:TEMP 'lumen-ffmpeg'
        Get-File 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' $zip
        if (Test-Path $extract) {
            Remove-Item -Recurse -Force $extract
        }
        Expand-Archive -Path $zip -DestinationPath $extract -Force
        $source = Get-ChildItem -Path $extract -Recurse -Filter 'ffmpeg.exe' |
            Select-Object -First 1
        $probe = Get-ChildItem -Path $extract -Recurse -Filter 'ffprobe.exe' |
            Select-Object -First 1
        if (-not $source) {
            throw 'В архиве ffmpeg не найден ffmpeg.exe'
        }
        Copy-Item $source.FullName $bin -Force
        if ($probe) {
            Copy-Item $probe.FullName $bin -Force
        }
        Remove-Item -Recurse -Force $extract, $zip
    } else {
        Write-Host "ffmpeg уже установлен: $ffmpeg"
    }
    $ffmpegVersion = (& $ffmpeg -version | Select-Object -First 1)
    Write-Host $ffmpegVersion
}

Write-Host ''
Write-Host "Утилиты установлены в $bin"
Write-Host 'Lumen найдёт их автоматически. Перезапустите приложение, если оно уже открыто.'
