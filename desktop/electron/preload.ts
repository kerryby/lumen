import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('lumen', {
    platform: process.platform,
    versions: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
    },
    window: {
        minimize: (): void => ipcRenderer.send('window:minimize'),
        toggleMaximize: (): void => ipcRenderer.send('window:toggle-maximize'),
        close: (): void => ipcRenderer.send('window:close'),
        onMaximized: (callback: (maximized: boolean) => void): (() => void) => {
            const handler = (_event: unknown, maximized: boolean): void => callback(maximized);
            ipcRenderer.on('window:maximized', handler);
            return () => ipcRenderer.off('window:maximized', handler);
        },
    },
    openExternal: (url: string): void => ipcRenderer.send('app:open-external', url),
});
