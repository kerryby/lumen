#!/usr/bin/env bash
# Устанавливает лаунчер и ярлык Lumen в пользовательский профиль.
# Пакеты не устанавливает: nodejs, yarn, yt-dlp и ffmpeg ставятся отдельно.
set -euo pipefail

repo_dir="$(cd -- "$(dirname -- "$(readlink -f -- "${BASH_SOURCE[0]}")")/.." && pwd)"
bin_dir="${XDG_BIN_HOME:-$HOME/.local/bin}"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
apps_dir="$data_dir/applications"
icons_dir="$data_dir/icons/hicolor/256x256/apps"

mkdir -p "$bin_dir" "$apps_dir" "$icons_dir"

ln -sfn "$repo_dir/scripts/lumen" "$bin_dir/lumen"
install -m 644 "$repo_dir/packaging/lumen.desktop" "$apps_dir/lumen.desktop"
install -m 644 "$repo_dir/public/icon.png" "$icons_dir/lumen.png"

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$apps_dir" >/dev/null 2>&1 || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$data_dir/icons/hicolor" >/dev/null 2>&1 || true
fi

printf 'Лаунчер: %s\n' "$bin_dir/lumen"
printf 'Ярлык:   %s\n' "$apps_dir/lumen.desktop"
printf 'Сборка:  cd %s && yarn install && yarn build\n' "$repo_dir"
