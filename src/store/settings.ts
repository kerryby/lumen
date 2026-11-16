import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../../shared/defaults';
import type { CredentialsStatus, ServicesStatus, Settings } from '../../shared/types';
import { api } from '../lib/api';

interface SettingsState {
    settings: Settings;
    services: ServicesStatus | null;
    credentials: CredentialsStatus | null;
    status: 'idle' | 'loading' | 'ready';
    busyCredentials: boolean;
    error: string | null;
    savedAt: number | null;
    load: () => Promise<void>;
    update: (patch: Partial<Settings>) => void;
    saveCredentials: (
        data: Partial<{
            soundcloudClientId: string;
            yandexToken: string;
            vkToken: string;
            spotifyClientId: string;
            spotifyClientSecret: string;
        }>,
    ) => Promise<boolean>;
    refreshServices: () => Promise<void>;
    dismissError: () => void;
    reset: () => void;
}

let saveTimer: number | null = null;
let pending: Partial<Settings> = {};

function clearSaveTimer(): void {
    if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
    }
    pending = {};
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
    settings: { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] },
    services: null,
    credentials: null,
    status: 'idle',
    busyCredentials: false,
    error: null,
    savedAt: null,

    load: async () => {
        set({ status: 'loading', error: null });
        try {
            const { settings } = await api.settings();
            set({ settings });
        } catch (error) {
            set({
                status: 'ready',
                error: error instanceof Error ? error.message : 'Не удалось загрузить настройки',
            });
            return;
        }
        try {
            const [{ status }, { status: credentials }] = await Promise.all([
                api.services(),
                api.credentials(),
            ]);
            set({ services: status, credentials, status: 'ready' });
        } catch (error) {
            set({
                status: 'ready',
                error: error instanceof Error ? error.message : 'Не удалось проверить сервисы',
            });
        }
    },

    update: (patch) => {
        const settings = { ...get().settings, ...patch };
        set({ settings, savedAt: null });
        pending = { ...pending, ...patch };
        if (saveTimer !== null) {
            window.clearTimeout(saveTimer);
        }
        saveTimer = window.setTimeout(() => {
            const payload = pending;
            pending = {};
            saveTimer = null;
            void api
                .saveSettings(payload)
                .then(() => set({ savedAt: Date.now() }))
                .catch((error: unknown) => {
                    set({
                        error:
                            error instanceof Error ? error.message : 'Не удалось сохранить настройки',
                    });
                });
        }, 350);
    },

    saveCredentials: async (data) => {
        set({ busyCredentials: true, error: null });
        try {
            const { status } = await api.saveCredentials(data);
            set({ credentials: status, busyCredentials: false });
            await get().refreshServices();
            return true;
        } catch (error) {
            set({
                busyCredentials: false,
                error: error instanceof Error ? error.message : 'Не удалось сохранить доступы',
            });
            return false;
        }
    },

    refreshServices: async () => {
        try {
            const [{ status }, { status: credentials }] = await Promise.all([
                api.services(),
                api.credentials(),
            ]);
            set({ services: status, credentials });
        } catch (error) {
            set({
                error: error instanceof Error ? error.message : 'Не удалось обновить статус сервисов',
            });
        }
    },

    dismissError: () => set({ error: null }),

    reset: () => {
        clearSaveTimer();
        set({
            settings: { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] },
            services: null,
            credentials: null,
            status: 'idle',
            busyCredentials: false,
            error: null,
            savedAt: null,
        });
    },
}));
