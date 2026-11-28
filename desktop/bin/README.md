# bin

Необязательные внешние утилиты для сборки:

- `yt-dlp.exe` — поиск и звук YouTube Music, Spotify и Яндекс-фолбэка;
- `ffmpeg.exe` и `ffprobe.exe` — обработка потоков для `yt-dlp`.

В режиме разработки Lumen также ищет их в `%LOCALAPPDATA%\Lumen\bin`.
Проще всего установить туда:

```powershell
yarn tools
```

Файлы из этого каталога попадают в `resources/bin` установленной версии
при запуске `yarn dist`.
