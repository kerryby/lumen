# Lumen

Музыкальный плеер для компьютера и телефона. Возможности источников и
воспроизведения различаются между настольной и Android-версиями.

В репозитории два проекта:

| Каталог | Что это | Платформы |
| --- | --- | --- |
| [`desktop/`](desktop/) | настольный плеер на Electron + React | Windows, Linux |
| [`android/`](android/) | мобильное приложение на Kotlin + Compose | Android 8.0+ |

## Быстрый старт

### Настольная версия

```bash
cd desktop
yarn install
yarn build
yarn start
```

- Windows: ярлыки создаёт `yarn shortcuts`, установщик — `yarn dist`.
- Linux: установка — `chmod +x scripts/install.sh scripts/lumen && ./scripts/install.sh`.

Подробности: [desktop/README.md](desktop/README.md).

### Android

Готовый APK собирается так:

```powershell
cd android
.\build-apk.ps1
```

Нужны JDK 17, Android SDK 35 и Gradle 8.11. Подробности, установка на телефон
и ограничения: [android/README.md](android/README.md). Android — отдельное
приложение: новые функции настольной версии и воспроизведение YouTube в нём
пока не реализованы. Release APK подписан отладочным ключом.

## Готовые сборки

Бинарники в git не хранятся: GitHub не принимает файлы больше 100 МБ, а
установщик Windows весит больше. Готовые `.exe` и `.apk` публикуются в разделе
**Releases** этого репозитория.

## Обход блокировки YouTube

Провайдеры в некоторых сетях блокируют YouTube по имени в TLS-рукопожатии:
соединение устанавливается, но дальше пакеты теряются. Lumen поднимает
локальный HTTP CONNECT-прокси на `127.0.0.1` и дробит первый TLS-пакет на
несколько записей — DPI не видит домен. Приём реализован и в настольной
версии (`desktop/server/youtube-tunnel.ts`), и в Android
(`android/app/.../net/TunnelProxy.kt`), поэтому VPN не нужен.

## Данные

Всё хранится локально: `%APPDATA%\Lumen` на Windows, `~/.config/Lumen` на
Linux, SharedPreferences на Android. Токены источников шифруются, наружу
сервер не слушает.
