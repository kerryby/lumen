import { existsSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from 'electron';
import type { FastifyInstance } from 'fastify';
import { API_PORT, APP_ID, APP_NAME, DEV_SERVER_URL } from '../shared/config';
import { createServer } from '../server';

const isDev = process.argv.includes('--dev');
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
    app.quit();
} else {
    app.setName(APP_NAME);
    // Единый AppUserModelID нужен Windows для группировки окна на панели задач,
    // иконки в уведомлениях и корректного ярлыка после установки.
    if (process.platform === 'win32') {
        app.setAppUserModelId(APP_ID);
    }
    app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
    app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
    // Порт отладки включается только явно через переменную окружения:
    // так можно проверить production-сборку, не открывая DevTools всегда.
    if (process.env.LUMEN_DEBUG_PORT) {
        app.commandLine.appendSwitch('remote-debugging-port', process.env.LUMEN_DEBUG_PORT);
    }
    if (process.env.WAYLAND_DISPLAY) {
        app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
    }

    let server: FastifyInstance | null = null;
    let mainWindow: BrowserWindow | null = null;

    function toolsDirectory(): string {
        // На Windows утилиты, скачанные install-tools.ps1, живут вне профиля
        // синхронизации; на Linux — в обычном ~/.local/bin.
        if (process.platform === 'win32') {
            const base = process.env.LOCALAPPDATA || app.getPath('userData');
            return path.join(base, APP_NAME, 'bin');
        }
        return path.join(process.env.HOME || app.getPath('home'), '.local', 'bin');
    }

    function iconPath(): string {
        const candidates = [
            path.join(process.resourcesPath, 'build', 'icon.ico'),
            path.join(process.resourcesPath, 'build', 'icon.png'),
            path.join(app.getAppPath(), 'build', 'icon.ico'),
            path.join(app.getAppPath(), 'build', 'icon.png'),
        ];
        return candidates.find((candidate) => existsSync(candidate)) ?? candidates[3]!;
    }

    function createWindow(): void {
        const workArea = screen.getPrimaryDisplay().workAreaSize;
        // Окно не обязано быть большим: стартуем примерно на 78% рабочей области,
        // но не меньше компактного размера и не больше 1280×860.
        const width = Math.min(1280, Math.max(720, Math.round(workArea.width * 0.78)));
        const height = Math.min(860, Math.max(480, Math.round(workArea.height * 0.78)));
        const window = new BrowserWindow({
            width,
            height,
            minWidth: 720,
            minHeight: 480,
            center: true,
            show: false,
            frame: false,
            backgroundColor: '#14120f',
            icon: iconPath(),
            title: APP_NAME,
            webPreferences: {
                preload: path.join(__dirname, 'preload.cjs'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                spellcheck: false,
                backgroundThrottling: false,
            },
        });
        mainWindow = window;

        if (isDev) {
            window.webContents.on('did-fail-load', (_event, code, description, url) => {
                console.error(`Не удалось загрузить ${url}: ${code} ${description}`);
            });
            window.webContents.on('render-process-gone', (_event, details) => {
                console.error('Renderer завершился:', details.reason);
            });
        }

        let revealed = false;
        const reveal = (): void => {
            if (revealed || window.isDestroyed()) return;
            revealed = true;
            window.show();
        };
        window.once('ready-to-show', reveal);
        window.webContents.once('did-finish-load', reveal);
        window.on('maximize', () => window.webContents.send('window:maximized', true));
        window.on('unmaximize', () => window.webContents.send('window:maximized', false));
        window.on('closed', () => {
            if (mainWindow === window) {
                mainWindow = null;
            }
        });

        const allowedOrigins = new Set([DEV_SERVER_URL, `http://127.0.0.1:${API_PORT}`]);
        window.webContents.setWindowOpenHandler(({ url }) => {
            if (url.startsWith('https://') || url.startsWith('http://')) {
                void shell.openExternal(url);
            }
            return { action: 'deny' };
        });
        window.webContents.on('will-navigate', (event, url) => {
            try {
                const target = new URL(url);
                if (!allowedOrigins.has(target.origin)) {
                    event.preventDefault();
                    if (target.protocol === 'https:' || target.protocol === 'http:') {
                        void shell.openExternal(url);
                    }
                }
            } catch {
                event.preventDefault();
            }
        });

        const target = isDev ? DEV_SERVER_URL : `http://127.0.0.1:${API_PORT}/`;
        void window
            .loadURL(target)
            .catch((error: unknown) => console.error('Не удалось открыть окно приложения:', error));
    }

    ipcMain.on('window:minimize', (event) => {
        BrowserWindow.fromWebContents(event.sender)?.minimize();
    });
    ipcMain.on('window:toggle-maximize', (event) => {
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window) return;
        if (window.isMaximized()) {
            window.unmaximize();
        } else {
            window.maximize();
        }
    });
    ipcMain.on('window:close', (event) => {
        BrowserWindow.fromWebContents(event.sender)?.close();
    });
    ipcMain.on('app:open-external', (_event, url: unknown) => {
        if (typeof url !== 'string') return;
        try {
            const parsed = new URL(url);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                void shell.openExternal(parsed.toString());
            }
        } catch {
            // некорректные ссылки из интерфейса просто игнорируются
        }
    });

    app.on('second-instance', () => {
        if (!mainWindow) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
    });

    app.whenReady().then(async () => {
        // В production меню не нужно: у окна своя рамка и свои кнопки.
        // В dev оставляем стандартное меню с DevTools и перезагрузкой.
        if (!isDev) {
            Menu.setApplicationMenu(null);
        }
        try {
            server = await createServer({
                dataDir: app.getPath('userData'),
                staticDir: path.join(app.getAppPath(), 'dist'),
                version: app.getVersion(),
                toolDirs: [
                    path.join(process.resourcesPath, 'bin'),
                    path.join(path.dirname(app.getPath('exe')), 'bin'),
                    path.join(app.getAppPath(), 'bin'),
                    toolsDirectory(),
                ],
            });
            await server.listen({ port: API_PORT, host: '127.0.0.1' });
            createWindow();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            dialog.showErrorBox('Lumen не запустился', message);
            app.quit();
        }

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createWindow();
            }
        });
    });

    app.on('before-quit', () => {
        if (server) {
            void server.close().catch(() => undefined);
            server = null;
        }
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit();
        }
    });
}
