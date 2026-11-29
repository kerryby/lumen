import { create } from 'zustand';
import type { Playlist, Track } from '../../shared/types';
import { api } from '../lib/api';

interface LibraryState {
    tracks: Track[];
    playlists: Playlist[];
    selectedPlaylist: string | null;
    selectPlaylist: (id: string | null) => void;
    createPlaylist: (name: string) => Promise<void>;
    deletePlaylist: (id: string) => Promise<void>;
    addPlaylistTrack: (id: string, track: Track) => Promise<void>;
    removePlaylistTrack: (id: string, track: Track) => Promise<void>;
    reorder: (from: number, to: number) => Promise<void>;
    reordering: boolean;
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

let generation = 0;
let libraryRevision = 0;
let playlistsRevision = 0;
let loadRevision = 0;

export const useLibraryStore = create<LibraryState>()((set, get) => ({
    tracks: [],
    playlists: [],
    selectedPlaylist: null,
    reordering: false,
    selectPlaylist: (id) => set({ selectedPlaylist: id }),
    createPlaylist: async (name) => {
        const currentGeneration = generation;
        try {
            const { playlist } = await api.createPlaylist(name);
            if (currentGeneration !== generation) return;
            playlistsRevision += 1;
            set((state) => ({ playlists: [playlist, ...state.playlists], selectedPlaylist: playlist.id, error: null }));
        } catch (error) { if (currentGeneration === generation) set({ error: error instanceof Error ? error.message : 'Не удалось создать плейлист' }); }
    },
    deletePlaylist: async (id) => {
        const currentGeneration = generation;
        try {
            await api.deletePlaylist(id);
            if (currentGeneration !== generation) return;
            playlistsRevision += 1;
            set((state) => ({ playlists: state.playlists.filter((item) => item.id !== id), selectedPlaylist: state.selectedPlaylist === id ? null : state.selectedPlaylist, error: null }));
        } catch (error) { if (currentGeneration === generation) set({ error: error instanceof Error ? error.message : 'Не удалось удалить плейлист' }); }
    },
    addPlaylistTrack: async (id, track) => {
        const currentGeneration = generation;
        try {
            const result = await api.addPlaylistTrack(id, track);
            if (currentGeneration !== generation) return;
            playlistsRevision += 1;
            set((state) => ({ playlists: state.playlists.map((item) => item.id === id ? { ...item, tracks: item.tracks.some((t) => t.key === track.key) ? item.tracks.map((t) => t.key === track.key ? result.track : t) : [...item.tracks, result.track] } : item), error: null }));
        } catch (error) { if (currentGeneration === generation) set({ error: error instanceof Error ? error.message : 'Не удалось добавить трек' }); }
    },
    removePlaylistTrack: async (id, track) => {
        const currentGeneration = generation;
        try {
            await api.removePlaylistTrack(id, track.key);
            if (currentGeneration !== generation) return;
            playlistsRevision += 1;
            set((state) => ({ playlists: state.playlists.map((item) => item.id === id ? { ...item, tracks: item.tracks.filter((t) => t.key !== track.key) } : item), error: null }));
        } catch (error) { if (currentGeneration === generation) set({ error: error instanceof Error ? error.message : 'Не удалось удалить трек' }); }
    },
    reorder: async (from, to) => {
        const previous = get().tracks;
        if (get().reordering || get().busy.size > 0) return;
        if (from === to || from < 0 || to < 0 || from >= previous.length || to >= previous.length) return;
        const tracks = [...previous];
        const [track] = tracks.splice(from, 1);
        if (!track) return;
        tracks.splice(to, 0, track);
        const currentGeneration = generation;
        libraryRevision += 1;
        set({ tracks, reordering: true });
        try { await api.reorderLibrary(tracks.map((item) => item.key)); }
        catch (error) {
            if (currentGeneration !== generation) return;
            set({ reordering: false });
            await get().load();
            if (currentGeneration === generation) set({ error: error instanceof Error ? error.message : 'Не удалось изменить порядок' });
        } finally { if (currentGeneration === generation) set({ reordering: false }); }
    },
    keys: new Set<string>(),
    busy: new Set<string>(),
    status: 'idle',
    error: null,

    load: async () => {
        const currentGeneration = generation;
        const currentLoad = ++loadRevision;
        const currentLibrary = libraryRevision;
        const currentPlaylists = playlistsRevision;
        set({ status: 'loading', error: null });
        try {
            const [{ tracks }, { playlists }] = await Promise.all([api.library(), api.playlists()]);
            if (currentGeneration !== generation || currentLoad !== loadRevision) return;
            set({
                ...(currentLibrary === libraryRevision && get().busy.size === 0 && !get().reordering ? { tracks, keys: new Set(tracks.map((track) => track.key)) } : {}),
                ...(currentPlaylists === playlistsRevision ? { playlists } : {}),
                status: 'ready',
            });
        } catch (error) {
            if (currentGeneration !== generation || currentLoad !== loadRevision) return;
            set({
                status: 'ready',
                error: error instanceof Error ? error.message : 'Не удалось загрузить библиотеку',
            });
        }
    },

    toggle: async (track) => {
        const state = get();
        if (state.busy.has(track.key) || state.reordering) return;
        const liked = state.keys.has(track.key);
        const busy = new Set(state.busy);
        busy.add(track.key);
        const currentGeneration = generation;
        const previousIndex = state.tracks.findIndex((item) => item.key === track.key);
        const previousTrack = state.tracks[previousIndex];
        libraryRevision += 1;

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
            if (currentGeneration !== generation) return;
            const nextBusy = new Set(get().busy);
            nextBusy.delete(track.key);
            set({ busy: nextBusy });
        } catch (error) {
            if (currentGeneration !== generation) return;
            const current = get();
            const nextBusy = new Set(current.busy);
            nextBusy.delete(track.key);
            const restoredTracks = current.tracks.filter((item) => item.key !== track.key);
            const restoredKeys = new Set(current.keys);
            if (liked && previousTrack) {
                restoredTracks.splice(Math.min(previousIndex, restoredTracks.length), 0, previousTrack);
                restoredKeys.add(track.key);
            } else {
                restoredKeys.delete(track.key);
            }
            libraryRevision += 1;
            set({
                tracks: restoredTracks,
                keys: restoredKeys,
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
        generation += 1;
        set({
            tracks: [],
            playlists: [],
            selectedPlaylist: null,
            reordering: false,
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
