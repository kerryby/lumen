import { create } from 'zustand';
import type { User } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface AuthState {
    user: User | null;
    status: 'idle' | 'loading' | 'ready';
    busy: boolean;
    error: string | null;
    init: () => Promise<void>;
    login: (username: string, password: string) => Promise<boolean>;
    register: (username: string, password: string, displayName?: string) => Promise<boolean>;
    logout: () => Promise<void>;
    updateDisplayName: (displayName: string) => Promise<boolean>;
    dismissError: () => void;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
    user: null,
    status: 'idle',
    busy: false,
    error: null,

    init: async () => {
        if (get().status !== 'idle') {
            return;
        }
        set({ status: 'loading' });
        try {
            const { user } = await api.me();
            set({ user, status: 'ready' });
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
                set({ user: null, status: 'ready' });
            } else {
                set({
                    status: 'ready',
                    error: error instanceof Error ? error.message : 'Не удалось проверить сессию',
                });
            }
        }
    },

    login: async (username, password) => {
        set({ busy: true, error: null });
        try {
            const { user } = await api.login(username, password);
            set({ user, busy: false });
            return true;
        } catch (error) {
            set({
                busy: false,
                error: error instanceof Error ? error.message : 'Не удалось войти',
            });
            return false;
        }
    },

    register: async (username, password, displayName) => {
        set({ busy: true, error: null });
        try {
            const { user } = await api.register(username, password, displayName);
            set({ user, busy: false });
            return true;
        } catch (error) {
            set({
                busy: false,
                error: error instanceof Error ? error.message : 'Не удалось создать аккаунт',
            });
            return false;
        }
    },

    logout: async () => {
        set({ busy: true });
        try {
            await api.logout();
        } catch {
            // даже если сервер недоступен, локальную сессию всё равно сбрасываем
        }
        set({ user: null, busy: false, error: null });
    },

    updateDisplayName: async (displayName) => {
        const user = get().user;
        if (!user) return false;
        try {
            const response = await api.updateAccount(displayName);
            set({ user: response.user, error: null });
            return true;
        } catch (error) {
            set({ error: error instanceof Error ? error.message : 'Не удалось изменить имя' });
            return false;
        }
    },

    dismissError: () => set({ error: null }),
}));
