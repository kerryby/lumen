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
let saveQueue: Promise<void> = Promise.resolve();
let generation = 0;
let revision = 0;
let loadingPatch: Partial<Settings> | null = null;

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
        const loadGeneration = generation;
        loadingPatch = { ...pending };
        set({ status: 'loading', error: null });
        try {
            await saveQueue;
            if (generation !== loadGeneration) return;
            const { settings } = await api.settings();
            if (generation !== loadGeneration) return;
            set({ settings: { ...settings, ...loadingPatch } });
            loadingPatch = null;
        } catch (error) {
            if (generation !== loadGeneration) return;
            loadingPatch = null;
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
            if (generation !== loadGeneration) return;
            set({ services: status, credentials, status: 'ready' });
        } catch (error) {
            if (generation !== loadGeneration) return;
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
        if (loadingPatch) loadingPatch = { ...loadingPatch, ...patch };
        revision += 1;
        if (saveTimer !== null) {
            window.clearTimeout(saveTimer);
        }
        saveTimer = window.setTimeout(() => {
            const payload = pending;
            pending = {};
            saveTimer = null;
            const saveGeneration = generation;
            const saveRevision = revision;
            saveQueue = saveQueue.then(async () => {
                if (saveGeneration !== generation) return;
                try {
                    await api.saveSettings(payload);
                    if (saveGeneration === generation && saveRevision === revision) {
                        set({ savedAt: Date.now() });
                    }
                } catch (error) {
                    if (saveGeneration !== generation) return;
                    set({
                        error:
                            error instanceof Error ? error.message : 'Не удалось сохранить настройки',
                    });
                }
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
        generation += 1;
        loadingPatch = null;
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
