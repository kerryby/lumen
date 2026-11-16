import { create } from 'zustand';
import type { Track } from '../../shared/types';
import { AudioEngine } from '../audio/engine';
import { absoluteImageUrl, api } from '../lib/api';
import { useSettingsStore } from './settings';

export type RepeatMode = 'off' | 'all' | 'one';

interface PlayerState {
    queue: Track[];
    index: number;
    currentTrack: Track | null;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    buffering: boolean;
    fading: boolean;
    volume: number;
    muted: boolean;
    repeat: RepeatMode;
    shuffle: boolean;
    error: string | null;
    playFromList: (tracks: Track[], selected: Track) => Promise<void>;
    playIndex: (index: number) => Promise<void>;
    toggle: () => void;
    next: () => Promise<void>;
    previous: () => void;
    seek: (seconds: number) => void;
    setVolume: (volume: number) => void;
    toggleMute: () => void;
    cycleRepeat: () => void;
    toggleShuffle: () => void;
    addToQueue: (track: Track) => void;
    playNext: (track: Track) => void;
    removeFromQueue: (index: number) => void;
    clearQueue: () => void;
    stop: () => void;
    dismissError: () => void;
}

function storedVolume(): number {
    try {
        const raw = window.localStorage.getItem('lumen.volume');
        const value = raw === null ? 0.8 : Number(raw);
        return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.8;
    } catch {
        return 0.8;
    }
}

function nextIndexFor(
    queue: Track[],
    index: number,
    shuffle: boolean,
    repeat: RepeatMode,
): number | null {
    if (queue.length === 0) return null;
    if (shuffle && queue.length > 1) {
        let candidate = index;
        while (candidate === index) {
            candidate = Math.floor(Math.random() * queue.length);
        }
        return candidate;
    }
    if (index + 1 < queue.length) return index + 1;
    if (repeat === 'all') return 0;
    return null;
}

function previousIndexFor(
    queue: Track[],
    index: number,
    shuffle: boolean,
    repeat: RepeatMode,
): number | null {
    if (queue.length === 0) return null;
    if (shuffle && queue.length > 1) {
        let candidate = index;
        while (candidate === index) {
            candidate = Math.floor(Math.random() * queue.length);
        }
        return candidate;
    }
    if (index > 0) return index - 1;
    if (repeat === 'all') return queue.length - 1;
    return null;
}

function remember(track: Track): void {
    void api.recordHistory(track).catch((error: unknown) => {
        console.warn('Не удалось сохранить историю прослушивания', error);
    });
}

function updateMediaSession(track: Track): void {
    if (!('mediaSession' in navigator)) {
        return;
    }
    const artwork = absoluteImageUrl(track.artworkUrl);
    navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album ?? '',
        artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/jpeg' }] : [],
    });
}

function setPositionState(currentTime: number, duration: number, isPlaying: boolean): void {
    if (!('mediaSession' in navigator)) {
        return;
    }
    try {
        if (duration > 0 && currentTime >= 0 && currentTime <= duration) {
            navigator.mediaSession.setPositionState({
                duration,
                position: currentTime,
                playbackRate: useSettingsStore.getState().settings.playbackRate,
            });
        }
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
        // некоторые Chromium-сборки не принимают position state — это не критично
    }
}

export const usePlayerStore = create<PlayerState>()((set, get) => {
    function prepareNext(currentIndex: number): void {
        const state = get();
        if (state.repeat === 'one') {
            engine.preload(null);
            return;
        }
        const index = nextIndexFor(state.queue, currentIndex, state.shuffle, state.repeat);
        if (index === null) {
            engine.preload(null);
            return;
        }
        const track = state.queue[index];
        if (track) {
            engine.preload({ track, index });
        }
    }

    function startTrack(index: number, queue: Track[]): Promise<void> {
        const track = queue[index];
        if (!track) {
            return Promise.resolve();
        }
        set({
            queue,
            index,
            currentTrack: track,
            currentTime: 0,
            duration: track.durationMs / 1000,
            error: null,
            fading: false,
        });
        updateMediaSession(track);
        remember(track);
        return engine.play(track).then(() => {
            const state = get();
            if (state.currentTrack?.key === track.key) {
                prepareNext(state.index);
            }
        });
    }

    return {
        queue: [],
        index: -1,
        currentTrack: null,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
        buffering: false,
        fading: false,
        volume: storedVolume(),
        muted: false,
        repeat: 'off',
        shuffle: false,
        error: null,

        playFromList: async (tracks, selected) => {
            const found = tracks.findIndex((track) => track.key === selected.key);
            if (found === -1) {
                await startTrack(0, [selected]);
                return;
            }
            await startTrack(found, tracks);
        },

        playIndex: async (index) => {
            const state = get();
            const queue = state.queue;
            if (index < 0 || index >= queue.length) return;
            await startTrack(index, queue);
        },

        toggle: () => {
            const state = get();
            if (!state.currentTrack) return;
            if (state.isPlaying) {
                engine.pause();
            } else {
                void engine.resume();
            }
        },

        next: async () => {
            const state = get();
            const index = nextIndexFor(state.queue, state.index, state.shuffle, state.repeat);
            if (index === null) {
                if (state.queue.length === 1 && state.repeat === 'all') {
                    await startTrack(0, state.queue);
                }
                return;
            }
            await startTrack(index, state.queue);
        },

        previous: () => {
            const state = get();
            if (state.currentTime > 3) {
                engine.seek(0);
                return;
            }
            const index = previousIndexFor(state.queue, state.index, state.shuffle, state.repeat);
            if (index === null) {
                engine.seek(0);
                return;
            }
            void startTrack(index, state.queue);
        },

        seek: (seconds) => {
            engine.seek(seconds);
        },

        setVolume: (volume) => {
            const clamped = Math.min(1, Math.max(0, volume));
            set({ volume: clamped, muted: clamped === 0 ? get().muted : false });
            engine.setVolume(get().muted ? 0 : clamped);
            try {
                window.localStorage.setItem('lumen.volume', String(clamped));
            } catch {
                // хранилище может быть недоступно — громкость просто не сохранится
            }
        },

        toggleMute: () => {
            const state = get();
            const muted = !state.muted;
            set({ muted });
            engine.setVolume(muted ? 0 : state.volume);
        },

        cycleRepeat: () => {
            const state = get();
            const repeat: RepeatMode =
                state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
            set({ repeat });
            engine.setLoop(repeat === 'one');
            prepareNext(state.index);
        },

        toggleShuffle: () => {
            const state = get();
            set({ shuffle: !state.shuffle });
            prepareNext(state.index);
        },

        addToQueue: (track) => {
            const state = get();
            if (state.currentTrack === null) {
                void get().playFromList([track], track);
                return;
            }
            const queue = [...state.queue, track];
            set({ queue });
            prepareNext(state.index);
        },

        playNext: (track) => {
            const state = get();
            if (state.currentTrack === null) {
                void get().playFromList([track], track);
                return;
            }
            const queue = [...state.queue];
            queue.splice(state.index + 1, 0, track);
            set({ queue });
            prepareNext(state.index);
        },

        removeFromQueue: (removeIndex) => {
            const state = get();
            if (removeIndex === state.index) return;
            if (removeIndex < 0 || removeIndex >= state.queue.length) return;
            const queue = state.queue.filter((_track, index) => index !== removeIndex);
            if (queue.length === 0) {
                get().stop();
                return;
            }
            const index = removeIndex < state.index ? state.index - 1 : state.index;
            set({ queue, index });
            prepareNext(index);
        },

        clearQueue: () => {
            engine.stop();
            set({
                queue: [],
                index: -1,
                currentTrack: null,
                isPlaying: false,
                currentTime: 0,
                duration: 0,
                buffering: false,
                fading: false,
            });
            if ('mediaSession' in navigator) {
                navigator.mediaSession.metadata = null;
                navigator.mediaSession.playbackState = 'none';
            }
        },

        stop: () => {
            engine.stop();
            set({ isPlaying: false, currentTime: 0, buffering: false, fading: false });
        },

        dismissError: () => set({ error: null }),
    };
});

const engine = new AudioEngine({
    onState: (patch) => {
        usePlayerStore.setState(patch);
        const state = usePlayerStore.getState();
        setPositionState(
            patch.currentTime ?? state.currentTime,
            patch.duration ?? state.duration,
            patch.isPlaying ?? state.isPlaying,
        );
    },
    onAdvance: (index) => {
        const state = usePlayerStore.getState();
        const track = state.queue[index];
        if (!track) {
            return;
        }
        usePlayerStore.setState({
            index,
            currentTrack: track,
            currentTime: 0,
            duration: track.durationMs / 1000,
            isPlaying: true,
            fading: false,
        });
        updateMediaSession(track);
        remember(track);
        const current = usePlayerStore.getState();
        if (current.repeat === 'one') {
            engine.preload(null);
            return;
        }
        const next = nextIndexFor(current.queue, index, current.shuffle, current.repeat);
        const nextTrack = next === null ? null : current.queue[next];
        if (next !== null && nextTrack) {
            engine.preload({ track: nextTrack, index: next });
        } else {
            engine.preload(null);
        }
    },
    onEnded: () => {
        usePlayerStore.setState({ isPlaying: false });
    },
    onError: (message) => {
        usePlayerStore.setState({ error: message, isPlaying: false, buffering: false });
    },
});

engine.setVolume(usePlayerStore.getState().muted ? 0 : usePlayerStore.getState().volume);

export function audioEngine(): AudioEngine {
    return engine;
}

export function resetPlayer(): void {
    const volume = usePlayerStore.getState().volume;
    engine.stop();
    engine.setLoop(false);
    usePlayerStore.setState({
        queue: [],
        index: -1,
        currentTrack: null,
        isPlaying: false,
        currentTime: 0,
        duration: 0,
        buffering: false,
        fading: false,
        muted: false,
        volume,
        error: null,
        repeat: 'off',
        shuffle: false,
    });
    engine.setVolume(volume);
}

if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => usePlayerStore.getState().toggle());
    navigator.mediaSession.setActionHandler('pause', () => usePlayerStore.getState().toggle());
    navigator.mediaSession.setActionHandler('nexttrack', () => {
        void usePlayerStore.getState().next();
    });
    navigator.mediaSession.setActionHandler('previoustrack', () =>
        usePlayerStore.getState().previous(),
    );
    navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
            usePlayerStore.getState().seek(details.seekTime);
        }
    });
    navigator.mediaSession.setActionHandler('seekbackward', () => {
        const state = usePlayerStore.getState();
        state.seek(Math.max(0, state.currentTime - 10));
    });
    navigator.mediaSession.setActionHandler('seekforward', () => {
        const state = usePlayerStore.getState();
        state.seek(Math.min(state.duration, state.currentTime + 10));
    });
    navigator.mediaSession.setActionHandler('stop', () => usePlayerStore.getState().stop());
}
