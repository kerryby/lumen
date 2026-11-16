/// <reference types="vite/client" />

interface LumenBridge {
    platform: string;
    versions: {
        electron: string;
        chrome: string;
        node: string;
    };
    window: {
        minimize: () => void;
        toggleMaximize: () => void;
        close: () => void;
        onMaximized: (callback: (maximized: boolean) => void) => () => void;
    };
    openExternal: (url: string) => void;
}

interface Window {
    lumen?: LumenBridge;
}

interface MediaSessionActionDetails {
    action: MediaSessionAction;
}
