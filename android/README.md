# Lumen Mobile (Android)

Отдельное Android-приложение: поиск и воспроизведение работают на телефоне,
компьютер не нужен.

## Что уже работает

- поиск в YouTube Music, SoundCloud и Яндекс.Музыке;
- воспроизведение SoundCloud целиком (HLS) и Яндекс.Музыки с OAuth-токеном;
- встроенный обход блокировки YouTube: локальный HTTP CONNECT-прокси
  на `127.0.0.1` дробит первый TLS-пакет, поэтому DPI не видит домен.
  Тот же приём, что в настольной версии, только внутри приложения;
- избранное, история прослушивания, темы, выбор качества;
- звук не обрывается при погасшем экране: на время игры плеер держит
  частичный wakelock;
- управление с экрана блокировки через MediaSession.

## Чего пока нет

- звук YouTube — следующий этап (NewPipeExtractor + потоковое извлечение);
- Spotify;
- эквалайзер, 8D/16D и кроссфейд;
- фоновая служба с уведомлением: музыка играет, пока жив процесс приложения;
  если смахнуть приложение из списка недавних, воспроизведение остановится.

## Установка

Готовый APK лежит в `release/android/Lumen-Mobile-0.1.0.apk`.

1. Скопируйте файл на телефон (кабель, облако, Telegram «Избранное»).
2. Откройте его на телефоне.
3. Разрешите установку из этого источника, если Android попросит.

Требуется Android 8.0 и новее (`minSdk 26`). APK подписан отладочным ключом —
для личной установки этого достаточно; при обновлении поверх старой версии
подпись должна совпадать, поэтому собирайте обновления тем же ключом
(`%USERPROFILE%\.android\debug.keystore`).

## Сборка

Из корня репозитория:

```powershell
yarn android:apk
```

Или напрямую:

```powershell
cd android
.\build-apk.ps1
```

Скрипт сам подставляет JDK 17, Android SDK и Gradle из
`%LOCALAPPDATA%\lumen-tools` (они уже установлены: `jdk17`, `android-sdk`,
`gradle-8.11.1`).

Ручная сборка:

```powershell
$env:JAVA_HOME = "$env:LOCALAPPDATA\lumen-tools\jdk17\jdk-17.0.21.1+2"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\lumen-tools\android-sdk"
cd android
& "$env:LOCALAPPDATA\lumen-tools\gradle-8.11.1\bin\gradle.bat" :app:assembleRelease
```

APK появится в `android/app/build/outputs/apk/release/app-release.apk`.

## Проверка сети без телефона

В проекте есть модуль `probe`: он компилирует те же файлы провайдеров и сети,
что входят в APK, и прогоняет поиск и получение потока на обычной JVM.

```powershell
cd android
& "$env:LOCALAPPDATA\lumen-tools\gradle-8.11.1\bin\gradle.bat" :probe:run --console=plain
```

Проверяются SoundCloud (поиск, HLS-плейлист, сегмент), Яндекс (поиск и
понятная ошибка без токена) и YouTube (поиск через локальный туннель).

## Яндекс.Музыка

Без токена Яндекс отдаёт только 30-секундное превью. В настройках приложения
есть кнопка «Получить токен»: после входа Яндекс показывает
`access_token=…` в адресе страницы. Можно вставить ссылку целиком — Lumen
достанет токен сам.

## Структура

- `app/src/main/java/com/kerryby/lumen/mobile/net/TunnelProxy.kt` — локальный
  прокси и дробление TLS для YouTube;
- `providers/` — SoundCloud, Яндекс.Музыка, YouTube (InnerTube);
- `playback/PlayerController.kt` — ExoPlayer, очередь, MediaSession;
- `ui/` — Compose-экраны поиска, библиотеки, настроек и плеера;
- `data/` — модели, настройки, библиотека, объединённый поиск;
- `probe/` — JVM-проверка сетевой части.
