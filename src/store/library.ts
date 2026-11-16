import { create } from 'zustand';
import type { Track } from '../../shared/types';
import { api } from '../lib/api';

interface LibraryState {
    tracks: Track[];
    keys: Set<string>;
    busy: Set<string>;
    status: 'idle' | 'loading' | 'ready';
    error: string | null;
    load: () => Promise<void>;
    toggle: (track: Track) => Promise<void>;
    remove: (track: Track) => Promise<void>;
    dismissError: () => void;
    reset: () => void;
}

export const useLibraryStore = create<LibraryState>()((set, get) => ({
    tracks: [],
    keys: new Set<string>(),
    busy: new Set<string>(),
    status: 'idle',
    error: null,

    load: async () => {
        set({ status: 'loading', error: null });
        try {
            const { tracks } = await api.library();
            set({
                tracks,
                keys: new Set(tracks.map((track) => track.key)),
                status: 'ready',
            });
        } catch (error) {
            set({
                status: 'ready',
                error: error instanceof Error ? error.message : 'Не удалось загрузить библиотеку',
            });
        }
    },

    toggle: async (track) => {
        const state = get();
        if (state.busy.has(track.key)) return;
        const liked = state.keys.has(track.key);
        const busy = new Set(state.busy);
        busy.add(track.key);
        const previousTracks = state.tracks;
        const previousKeys = state.keys;

        const keys = new Set(state.keys);
        let tracks: Track[];
        if (liked) {
            keys.delete(track.key);
            tracks = state.tracks.filter((item) => item.key !== track.key);
        } else {
            keys.add(track.key);
            tracks = [track, ...state.tracks.filter((item) => item.key !== track.key)];
        }
        set({ tracks, keys, busy, error: null });

        try {
            if (liked) {
                await api.unlike(track.key);
            } else {
                await api.like(track);
            }
            const nextBusy = new Set(get().busy);
            nextBusy.delete(track.key);
            set({ busy: nextBusy });
        } catch (error) {
            const nextBusy = new Set(get().busy);
            nextBusy.delete(track.key);
            set({
                tracks: previousTracks,
                keys: previousKeys,
                busy: nextBusy,
                error: error instanceof Error ? error.message : 'Не удалось изменить библиотеку',
            });
        }
    },

    remove: async (track) => {
        if (!get().keys.has(track.key)) return;
        await get().toggle(track);
    },

    dismissError: () => set({ error: null }),

    reset: () => {
        set({
            tracks: [],
            keys: new Set<string>(),
            busy: new Set<string>(),
            status: 'idle',
            error: null,
        });
    },
}));

export function useIsLiked(key: string | undefined): boolean {
    return useLibraryStore((state) => (key ? state.keys.has(key) : false));
}
