import Hls from 'hls.js';
import type { PlaybackSource, Track } from '../../shared/types';
import { api } from '../lib/api';

export interface EngineStatePatch {
    isPlaying?: boolean;
    currentTime?: number;
    duration?: number;
    buffering?: boolean;
    fading?: boolean;
}

export interface PreloadEntry {
    track: Track;
    index: number;
}

export interface EngineCallbacks {
    onState: (patch: EngineStatePatch) => void;
    onAdvance: (index: number) => void;
    onEnded: () => void;
    onError: (message: string) => void;
}

interface Deck {
    audio: HTMLAudioElement;
    gain: GainNode | null;
    hls: Hls | null;
    track: Track | null;
    ready: boolean;
    loadId: number;
}

const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 2;
const RATE_RAMP_MS = 300;

// Переключение трека само прерывает предыдущий play(): Chromium отвечает
// AbortError «The play() request was interrupted by a new load request».
// Это штатный сценарий смены трека, а не ошибка — показывать её незачем.
function isPlayInterruption(error: unknown): boolean {
    return (
        error instanceof Error &&
        (error.name === 'AbortError' || /interrupted by/i.test(error.message))
    );
}

function waitForCanPlay(deck: Deck, timeoutMs = 30000): Promise<void> {
    const audio = deck.audio;
    if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error('Аудио не загрузилось вовремя'));
        }, timeoutMs);
        const cleanup = (): void => {
            window.clearTimeout(timer);
            audio.removeEventListener('canplay', onCanPlay);
            audio.removeEventListener('error', onError);
        };
        const onCanPlay = (): void => {
            cleanup();
            resolve();
        };
        const onError = (): void => {
            cleanup();
            reject(new Error('Браузер не смог открыть аудиопоток'));
        };
        audio.addEventListener('canplay', onCanPlay);
        audio.addEventListener('error', onError);
    });
}

export class AudioEngine {
    private readonly decks: [Deck, Deck];
    private readonly callbacks: EngineCallbacks;
    private context: AudioContext | null = null;
    private master: GainNode | null = null;
    private filters: BiquadFilterNode[] = [];
    private rateFrame: number | null = null;
    private active = 0;
    private volume = 0.8;
    private playbackRate = 1;
    private eqEnabled = false;
    private eqBands = new Array(10).fill(0) as number[];
    private crossfadeEnabled = true;
    private crossfadeSec = 6;
    private loop = false;
    private next: PreloadEntry | null = null;
    private nextLoad: Promise<boolean> | null = null;
    private playRequest = 0;
    private fading = false;
    private fadeTimer: number | null = null;
    private ticker: number | null = null;
    private disposed = false;

    constructor(callbacks: EngineCallbacks) {
        this.callbacks = callbacks;
        this.decks = [this.createDeck(), this.createDeck()];
        this.ticker = window.setInterval(() => this.tick(), 250);
    }

    private createDeck(): Deck {
        const audio = new Audio();
        audio.preload = 'auto';
        audio.crossOrigin = 'anonymous';
        // Как в Dotify: скорость меняет и высоту тона (pitch shift).
        audio.preservesPitch = false;
        const deck: Deck = {
            audio,
            gain: null,
            hls: null,
            track: null,
            ready: false,
            loadId: 0,
        };
        audio.addEventListener('play', () => {
            if (this.decks[this.active] === deck) {
                this.callbacks.onState({ isPlaying: true });
            }
        });
        audio.addEventListener('pause', () => {
            if (this.decks[this.active] === deck && !this.fading) {
                this.callbacks.onState({ isPlaying: false });
            }
        });
        audio.addEventListener('waiting', () => {
            if (this.decks[this.active] === deck) {
                this.callbacks.onState({ buffering: true });
            }
        });
        audio.addEventListener('playing', () => {
            if (this.decks[this.active] === deck) {
                this.callbacks.onState({ isPlaying: true, buffering: false });
            }
        });
        audio.addEventListener('stalled', () => {
            if (this.decks[this.active] === deck && !audio.paused) {
                this.callbacks.onState({ isPlaying: true, buffering: true });
            }
        });
        audio.addEventListener('error', () => {
            if (this.decks[this.active] === deck && deck.ready && deck.track) {
                this.callbacks.onState({ isPlaying: false, buffering: false });
                const detail = audio.error?.message;
                this.callbacks.onError(detail ? `Ошибка аудио: ${detail}` : 'Аудиопоток прервался');
            }
        });
        audio.addEventListener('ended', () => this.handleEnded(deck));
        return deck;
    }

    private ensureGraph(): void {
        if (this.context) {
            return;
        }
        const context = new AudioContext({ latencyHint: 'playback' });
        this.context = context;
        for (const deck of this.decks) {
            const source = context.createMediaElementSource(deck.audio);
            const gain = context.createGain();
            gain.gain.value = 0;
            source.connect(gain);
            deck.gain = gain;
        }
        this.filters = EQ_FREQUENCIES.map((frequency) => {
            const filter = context.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = frequency;
            filter.Q.value = 1.1;
            filter.gain.value = 0;
            return filter;
        });
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -8;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;
        const master = context.createGain();
        master.gain.value = this.volume * 0.9;
        this.master = master;

        for (const deck of this.decks) {
            deck.gain?.connect(this.filters[0]!);
        }
        for (let index = 0; index < this.filters.length - 1; index += 1) {
            this.filters[index]!.connect(this.filters[index + 1]!);
        }
        this.filters[this.filters.length - 1]!.connect(compressor);
        compressor.connect(master);
        master.connect(context.destination);
        this.applyEq();
    }

    private applyEq(): void {
        this.filters.forEach((filter, index) => {
            filter.gain.value = this.eqEnabled ? (this.eqBands[index] ?? 0) : 0;
        });
    }

    private activeDeck(): Deck {
        return this.decks[this.active]!;
    }

    private idleDeck(): Deck {
        return this.decks[1 - this.active]!;
    }

    private async loadInto(deck: Deck, track: Track): Promise<boolean> {
        this.stopDeck(deck);
        const loadId = deck.loadId;
        deck.track = track;
        deck.ready = false;
        let source: PlaybackSource;
        try {
            const response = await api.play(track);
            source = response.source;
        } catch (error) {
            if (loadId === deck.loadId && deck === this.activeDeck()) {
                this.callbacks.onError(error instanceof Error ? error.message : String(error));
            }
            return false;
        }
        if (loadId !== deck.loadId) {
            return false;
        }
        try {
            if (source.kind === 'hls') {
                await this.attachHls(deck, source.url, loadId);
            } else {
                deck.audio.src = source.url;
                deck.audio.load();
                await waitForCanPlay(deck);
            }
            if (loadId !== deck.loadId) {
                return false;
            }
            deck.ready = true;
            deck.audio.loop = this.loop;
            deck.audio.preservesPitch = false;
            deck.audio.playbackRate = this.playbackRate;
            return true;
        } catch (error) {
            if (loadId === deck.loadId) {
                const active = deck === this.activeDeck();
                this.stopDeck(deck);
                if (active) this.callbacks.onError(error instanceof Error ? error.message : String(error));
            }
            return false;
        }
    }

    private attachHls(deck: Deck, url: string, loadId: number): Promise<void> {
        if (!Hls.isSupported()) {
            return Promise.reject(new Error('HLS не поддерживается в этой сборке'));
        }
        return new Promise((resolve, reject) => {
            const hls = new Hls({ enableWorker: true });
            deck.hls = hls;
            let settled = false;
            const timer = window.setTimeout(() => {
                if (!settled) {
                    settled = true;
                    hls.destroy();
                    deck.hls = null;
                    reject(new Error('HLS-поток не загрузился вовремя'));
                }
            }, 30000);
            const finish = (error?: Error): void => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                if (error) {
                    hls.destroy();
                    deck.hls = null;
                    reject(error);
                } else {
                    resolve();
                }
            };
            hls.on(Hls.Events.ERROR, (_event, data) => {
                if (data.fatal) {
                    finish(new Error(`Ошибка HLS: ${data.details}`));
                }
            });
            deck.audio.addEventListener(
                'canplay',
                () => {
                    if (loadId === deck.loadId) {
                        finish();
                    }
                },
                { once: true },
            );
            hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url));
            hls.attachMedia(deck.audio);
        });
    }

    private stopDeck(deck: Deck): void {
        deck.loadId += 1;
        deck.ready = false;
        deck.track = null;
        if (deck.hls) {
            deck.hls.destroy();
            deck.hls = null;
        }
        deck.audio.pause();
        deck.audio.removeAttribute('src');
        deck.audio.load();
        if (deck.gain && this.context) {
            deck.gain.gain.cancelScheduledValues(this.context.currentTime);
            deck.gain.gain.setValueAtTime(0, this.context.currentTime);
        }
    }

    private fade(deck: Deck, from: number, to: number, duration: number, kind: 'in' | 'out'): void {
        if (!this.context || !deck.gain) {
            return;
        }
        const gain = deck.gain.gain;
        const now = this.context.currentTime;
        gain.cancelScheduledValues(now);
        if (duration <= 0.02) {
            gain.setValueAtTime(to, now);
            return;
        }
        const points = 64;
        const curve = new Float32Array(points);
        for (let index = 0; index < points; index += 1) {
            const position = index / (points - 1);
            const shaped =
                kind === 'in'
                    ? from + (to - from) * Math.sin((position * Math.PI) / 2)
                    : to + (from - to) * Math.cos((position * Math.PI) / 2);
            curve[index] = shaped;
        }
        try {
            gain.setValueCurveAtTime(curve, now, duration);
        } catch {
            gain.setValueAtTime(to, now);
        }
    }

    async play(track: Track): Promise<void> {
        const requestId = ++this.playRequest;
        this.ensureGraph();
        if (this.context) {
            await this.context.resume();
        }
        if (requestId !== this.playRequest || this.disposed) return;
        this.cancelCrossfade();
        this.next = null;
        this.nextLoad = null;
        const oldActive = this.active;
        this.stopDeck(this.decks[oldActive]!);
        this.stopDeck(this.decks[1 - oldActive]!);
        const deck = this.decks[oldActive]!;
        this.active = oldActive;
        const loaded = await this.loadInto(deck, track);
        if (!loaded || this.disposed || requestId !== this.playRequest) {
            return;
        }
        this.callbacks.onState({
            isPlaying: false,
            buffering: true,
            currentTime: 0,
            duration: track.durationMs / 1000,
        });
        try {
            await deck.audio.play();
        } catch (error) {
            if (isPlayInterruption(error)) {
                return;
            }
            this.callbacks.onError(
                error instanceof Error
                    ? `Не удалось начать воспроизведение: ${error.message}`
                    : 'Не удалось начать воспроизведение',
            );
            return;
        }
        if (requestId !== this.playRequest || this.disposed) return;
        this.fade(deck, 0, 1, 0.18, 'in');
        this.callbacks.onState({
            isPlaying: true,
            buffering: false,
            currentTime: deck.audio.currentTime,
            duration: Number.isFinite(deck.audio.duration) ? deck.audio.duration : track.durationMs / 1000,
        });
        this.tick();
    }

    preload(entry: PreloadEntry | null): void {
        this.next = entry;
        if (!entry) {
            this.nextLoad = null;
            return;
        }
        if (this.fading) {
            return;
        }
        const deck = this.idleDeck();
        if (deck.ready && deck.track?.key === entry.track.key) {
            this.nextLoad = Promise.resolve(true);
            return;
        }
        this.nextLoad = this.loadInto(deck, entry.track);
    }

    private cancelCrossfade(): void {
        if (this.fadeTimer !== null) {
            window.clearTimeout(this.fadeTimer);
            this.fadeTimer = null;
        }
        if (this.fading) {
            const idle = this.idleDeck();
            idle.audio.pause();
            if (idle.gain && this.context) {
                idle.gain.gain.cancelScheduledValues(this.context.currentTime);
                idle.gain.gain.setValueAtTime(0, this.context.currentTime);
            }
            const active = this.activeDeck();
            if (active.gain && this.context) {
                active.gain.gain.cancelScheduledValues(this.context.currentTime);
                active.gain.gain.setValueAtTime(1, this.context.currentTime);
            }
            this.callbacks.onState({ fading: false });
        }
        this.fading = false;
    }

    private beginCrossfade(remaining: number): void {
        const next = this.next;
        const deck = this.idleDeck();
        if (!next || !deck.ready || this.fading) {
            return;
        }
        this.fading = true;
        this.callbacks.onState({ fading: true });
        const duration = Math.max(0.6, Math.min(this.crossfadeSec, remaining));
        const incoming = deck;
        const outgoing = this.activeDeck();
        incoming.audio.currentTime = 0;
        this.fade(incoming, 0, 1, duration, 'in');
        this.fade(outgoing, 1, 0, duration, 'out');
        void incoming.audio.play().catch((error: unknown) => {
            this.fading = false;
            this.callbacks.onState({ fading: false });
            if (isPlayInterruption(error)) {
                return;
            }
            this.callbacks.onError(
                error instanceof Error ? error.message : 'Не удалось запустить следующий трек',
            );
        });
        const nextIndex = next.index;
        this.fadeTimer = window.setTimeout(() => {
            this.finishCrossfade(nextIndex);
        }, duration * 1000);
    }

    private finishCrossfade(nextIndex: number): void {
        if (!this.fading) {
            return;
        }
        this.fading = false;
        this.fadeTimer = null;
        const outgoing = this.activeDeck();
        this.active = 1 - this.active;
        const incoming = this.activeDeck();
        if (incoming.gain && this.context) {
            incoming.gain.gain.cancelScheduledValues(this.context.currentTime);
            incoming.gain.gain.setValueAtTime(1, this.context.currentTime);
        }
        this.stopDeck(outgoing);
        this.next = null;
        this.nextLoad = null;
        this.callbacks.onState({
            fading: false,
            isPlaying: true,
            currentTime: 0,
            duration: Number.isFinite(incoming.audio.duration)
                ? incoming.audio.duration
                : (incoming.track?.durationMs ?? 0) / 1000,
        });
        this.callbacks.onAdvance(nextIndex);
    }

    private async handleEnded(deck: Deck): Promise<void> {
        if (deck !== this.activeDeck()) {
            return;
        }
        if (this.fading) {
            this.finishCrossfade(this.next?.index ?? 0);
            return;
        }
        if (this.loop) {
            return;
        }
        const next = this.next;
        if (!next) {
            this.callbacks.onState({ isPlaying: false, currentTime: 0 });
            this.callbacks.onEnded();
            return;
        }
        const idle = this.idleDeck();
        if (!idle.ready) {
            if (this.nextLoad) {
                const ok = await this.nextLoad;
                if (!ok) {
                    this.callbacks.onEnded();
                    return;
                }
            } else {
                this.callbacks.onEnded();
                return;
            }
        }
        if (this.next !== next) {
            return;
        }
        const incoming = this.idleDeck();
        if (!incoming.ready) {
            this.callbacks.onEnded();
            return;
        }
        incoming.audio.currentTime = 0;
        try {
            await incoming.audio.play();
        } catch (error) {
            if (isPlayInterruption(error)) {
                return;
            }
            this.callbacks.onError(
                error instanceof Error ? error.message : 'Не удалось запустить следующий трек',
            );
            this.callbacks.onEnded();
            return;
        }
        if (incoming.gain && this.context) {
            incoming.gain.gain.cancelScheduledValues(this.context.currentTime);
            incoming.gain.gain.setValueAtTime(1, this.context.currentTime);
        }
        const previous = this.activeDeck();
        this.active = 1 - this.active;
        this.stopDeck(previous);
        this.next = null;
        this.nextLoad = null;
        this.callbacks.onState({
            isPlaying: true,
            currentTime: 0,
            duration: Number.isFinite(incoming.audio.duration)
                ? incoming.audio.duration
                : (incoming.track?.durationMs ?? 0) / 1000,
        });
        this.callbacks.onAdvance(next.index);
    }

    private tick(): void {
        if (!this.context || this.disposed) {
            return;
        }
        const deck = this.activeDeck();
        const audio = deck.audio;
        if (!audio.paused) {
            this.callbacks.onState({
                isPlaying: !audio.ended,
                currentTime: audio.currentTime,
                duration: Number.isFinite(audio.duration)
                    ? audio.duration
                    : (deck.track?.durationMs ?? 0) / 1000,
            });
            if (this.crossfadeEnabled && this.next && !this.fading) {
                const remaining = audio.duration - audio.currentTime;
                if (
                    Number.isFinite(remaining) &&
                    remaining > 0 &&
                    remaining <= this.crossfadeSec + 0.2 &&
                    this.idleDeck().ready
                ) {
                    this.beginCrossfade(remaining);
                }
            }
        }
    }

    pause(): void {
        this.playRequest += 1;
        const deck = this.activeDeck();
        if (this.fading) {
            this.cancelCrossfade();
        }
        deck.audio.pause();
        this.callbacks.onState({ isPlaying: false });
    }

    async resume(): Promise<void> {
        this.ensureGraph();
        if (this.context) {
            await this.context.resume();
        }
        const deck = this.activeDeck();
        if (!deck.track || !deck.ready) {
            return;
        }
        try {
            await deck.audio.play();
        } catch (error) {
            this.callbacks.onError(
                error instanceof Error ? error.message : 'Не удалось продолжить воспроизведение',
            );
        }
    }

    seek(seconds: number): void {
        const deck = this.activeDeck();
        if (!deck.track) {
            return;
        }
        const duration = Number.isFinite(deck.audio.duration) ? deck.audio.duration : 0;
        deck.audio.currentTime = Math.max(0, Math.min(seconds, duration));
        this.callbacks.onState({ currentTime: deck.audio.currentTime });
    }

    setVolume(volume: number): void {
        this.volume = volume;
        if (this.master && this.context) {
            this.master.gain.setTargetAtTime(volume * 0.9, this.context.currentTime, 0.02);
        }
    }

    setPlaybackRate(rate: number): void {
        const clamped = Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rate));
        const previous = this.playbackRate;
        this.playbackRate = clamped;
        for (const deck of this.decks) {
            deck.audio.preservesPitch = false;
            deck.audio.defaultPlaybackRate = clamped;
        }
        if (this.rateFrame !== null) {
            window.cancelAnimationFrame(this.rateFrame);
            this.rateFrame = null;
        }
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduceMotion || Math.abs(previous - clamped) < 0.01) {
            for (const deck of this.decks) {
                deck.audio.playbackRate = clamped;
            }
            return;
        }
        // Dotify плавно подводит скорость за 300 мс с кубическим затуханием.
        const from = this.decks.map((deck) => deck.audio.playbackRate);
        const start = performance.now();
        const animate = (now: number): void => {
            this.rateFrame = null;
            const progress = Math.min(1, (now - start) / RATE_RAMP_MS);
            const eased = 1 - Math.pow(1 - progress, 3);
            this.decks.forEach((deck, index) => {
                const startRate = from[index] ?? clamped;
                deck.audio.playbackRate = startRate + (clamped - startRate) * eased;
            });
            if (progress < 1) {
                this.rateFrame = window.requestAnimationFrame(animate);
            }
        };
        this.rateFrame = window.requestAnimationFrame(animate);
    }

    setEq(enabled: boolean, bands: number[]): void {
        this.eqEnabled = enabled;
        this.eqBands = bands;
        this.applyEq();
    }

    setCrossfade(enabled: boolean, seconds: number): void {
        this.crossfadeEnabled = enabled;
        this.crossfadeSec = seconds;
    }

    setLoop(loop: boolean): void {
        this.loop = loop;
        for (const deck of this.decks) {
            deck.audio.loop = loop;
        }
    }

    stop(): void {
        this.playRequest += 1;
        this.cancelCrossfade();
        this.next = null;
        this.nextLoad = null;
        this.stopDeck(this.decks[0]!);
        this.stopDeck(this.decks[1]!);
        this.callbacks.onState({ isPlaying: false, currentTime: 0, duration: 0, buffering: false });
    }

    dispose(): void {
        this.disposed = true;
        if (this.ticker !== null) {
            window.clearInterval(this.ticker);
            this.ticker = null;
        }
        if (this.rateFrame !== null) {
            window.cancelAnimationFrame(this.rateFrame);
            this.rateFrame = null;
        }
        this.stop();
        if (this.context) {
            void this.context.close();
            this.context = null;
        }
    }
}
