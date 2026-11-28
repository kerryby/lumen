import Hls from 'hls.js';
import type { PlaybackSource, SpatialReverb, SpatialSettings, Track } from '../../shared/types';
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
    spatial: SpatialNodes | null;
    hls: Hls | null;
    track: Track | null;
    ready: boolean;
    loadId: number;
}

interface SpatialNodes {
    dry: GainNode;
    wet: GainNode;
    convolver: ConvolverNode;
    panner: StereoPannerNode;
    panner2: StereoPannerNode;
    lowPass: BiquadFilterNode;
    highPass: BiquadFilterNode;
    sum: GainNode;
}

const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 2;
const RATE_RAMP_MS = 300;
// 16D в Dotify делит сигнал на две полосы и разводит их двумя паннерами.
const SPLIT_FREQUENCY = 1800;

const REVERB_SPECS: Record<
    Exclude<SpatialReverb, 'off'>,
    { seconds: number; exponent: number; dry: number; wet: number }
> = {
    headphones: { seconds: 0.25, exponent: 4, dry: 0.95, wet: 0.25 },
    room: { seconds: 0.8, exponent: 2.5, dry: 0.9, wet: 0.4 },
    hall: { seconds: 2.2, exponent: 2, dry: 0.75, wet: 0.55 },
};

type RotationMode = 'off' | '8d' | '16d';

// Импульс реверберации Dotify: затухающий белый шум без внешних файлов.
function noiseImpulse(context: AudioContext, seconds: number, exponent: number): AudioBuffer {
    const length = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        const data = buffer.getChannelData(channel);
        for (let index = 0; index < length; index += 1) {
            data[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / length, exponent);
        }
    }
    return buffer;
}

function disconnectNode(node: AudioNode | null): void {
    try {
        node?.disconnect();
    } catch {
        // Узел уже отключён — повторное отключение не считается ошибкой.
    }
}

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
    private rotationMode: RotationMode = 'off';
    private spatialDimension = 0;
    private spatialIntensity = 1;
    private spatialSpeed = 1;
    private spatialReverb: SpatialReverb = 'off';
    private reverbBuffers = new Map<SpatialReverb, AudioBuffer>();
    private rotationFrame: number | null = null;
    private pannerAngle = 0;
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
            spatial: null,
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
                this.callbacks.onState({ buffering: false });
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
        this.rotationMode = this.spatialMode();
        for (const deck of this.decks) {
            const source = context.createMediaElementSource(deck.audio);
            const gain = context.createGain();
            gain.gain.value = 0;
            source.connect(gain);
            deck.gain = gain;
            deck.spatial = this.createSpatialNodes(context);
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
            this.routeDeck(deck);
        }
        for (let index = 0; index < this.filters.length - 1; index += 1) {
            this.filters[index]!.connect(this.filters[index + 1]!);
        }
        this.filters[this.filters.length - 1]!.connect(compressor);
        compressor.connect(master);
        master.connect(context.destination);
        this.applyEq();
        this.applySpatial();
    }

    private spatialMode(): RotationMode {
        if (this.spatialDimension <= 0) {
            return 'off';
        }
        return this.spatialDimension < 12 ? '8d' : '16d';
    }

    private createSpatialNodes(context: AudioContext): SpatialNodes {
        const dry = context.createGain();
        dry.gain.value = 1;
        const wet = context.createGain();
        wet.gain.value = 0;
        const convolver = context.createConvolver();
        const panner = context.createStereoPanner();
        const panner2 = context.createStereoPanner();
        const lowPass = context.createBiquadFilter();
        lowPass.type = 'lowpass';
        lowPass.frequency.value = SPLIT_FREQUENCY;
        const highPass = context.createBiquadFilter();
        highPass.type = 'highpass';
        highPass.frequency.value = SPLIT_FREQUENCY;
        const sum = context.createGain();
        return { dry, wet, convolver, panner, panner2, lowPass, highPass, sum };
    }

    // Цепочка Dotify: сухой и мокрый сигнал идут в StereoPanner,
    // а 16D дополнительно делится на две полосы и разводится двумя паннерами.
    private routeDeck(deck: Deck): void {
        if (!deck.gain || !deck.spatial || !this.filters[0]) {
            return;
        }
        const nodes = deck.spatial;
        for (const node of [
            deck.gain,
            nodes.dry,
            nodes.wet,
            nodes.convolver,
            nodes.panner,
            nodes.panner2,
            nodes.lowPass,
            nodes.highPass,
            nodes.sum,
        ]) {
            disconnectNode(node);
        }
        deck.gain.connect(nodes.dry);
        deck.gain.connect(nodes.convolver);
        nodes.convolver.connect(nodes.wet);
        if (this.rotationMode === '16d') {
            nodes.dry.connect(nodes.lowPass);
            nodes.dry.connect(nodes.highPass);
            nodes.wet.connect(nodes.lowPass);
            nodes.wet.connect(nodes.highPass);
            nodes.lowPass.connect(nodes.panner);
            nodes.highPass.connect(nodes.panner2);
            nodes.panner.connect(nodes.sum);
            nodes.panner2.connect(nodes.sum);
        } else {
            nodes.dry.connect(nodes.panner);
            nodes.wet.connect(nodes.panner);
            nodes.panner.connect(nodes.sum);
        }
        nodes.sum.connect(this.filters[0]);
    }

    private reverbBuffer(mode: Exclude<SpatialReverb, 'off'>): AudioBuffer {
        const cached = this.reverbBuffers.get(mode);
        if (cached) {
            return cached;
        }
        const spec = REVERB_SPECS[mode];
        const buffer = noiseImpulse(this.context!, spec.seconds, spec.exponent);
        this.reverbBuffers.set(mode, buffer);
        return buffer;
    }

    private applySpatial(): void {
        const nextMode = this.spatialMode();
        const modeChanged = nextMode !== this.rotationMode;
        this.rotationMode = nextMode;
        if (!this.context) {
            return;
        }
        // Dotify пересобирает цикл вращения при каждом изменении объёма.
        if (this.rotationFrame !== null) {
            window.cancelAnimationFrame(this.rotationFrame);
            this.rotationFrame = null;
        }
        const spec = this.spatialReverb === 'off' ? null : REVERB_SPECS[this.spatialReverb];
        const buffer =
            this.spatialReverb === 'off' ? null : this.reverbBuffer(this.spatialReverb);
        for (const deck of this.decks) {
            const nodes = deck.spatial;
            if (!nodes) {
                continue;
            }
            if (modeChanged) {
                this.routeDeck(deck);
            }
            if (nodes.convolver.buffer !== buffer) {
                nodes.convolver.buffer = buffer;
            }
            nodes.dry.gain.value = spec?.dry ?? 1;
            nodes.wet.gain.value = spec?.wet ?? 0;
        }
        if (nextMode === 'off') {
            for (const deck of this.decks) {
                const nodes = deck.spatial;
                if (!nodes) {
                    continue;
                }
                nodes.panner.pan.value = 0;
                nodes.panner2.pan.value = 0;
            }
            return;
        }
        this.pannerAngle = 0;
        this.startRotation();
    }

    private startRotation(): void {
        const step = (): void => {
            this.rotationFrame = null;
            if (!this.context || this.spatialDimension <= 0 || this.disposed) {
                return;
            }
            // Скорость облёта и глубина панорамы — формулы Dotify.
            this.pannerAngle +=
                (0.006 + (this.spatialDimension / 16) * 0.022) * this.spatialSpeed;
            const intensity = this.spatialIntensity;
            const pan = Math.sin(this.pannerAngle) * intensity;
            const second = Math.sin(this.pannerAngle * 1.25 + Math.PI / 2) * intensity;
            const room =
                this.spatialReverb === 'hall' ? 0.7 : this.spatialReverb === 'room' ? 0.85 : 0.9;
            const dry = room + 0.1 * Math.cos(this.pannerAngle) * intensity;
            for (const deck of this.decks) {
                const nodes = deck.spatial;
                if (!nodes) {
                    continue;
                }
                nodes.panner.pan.value = Math.max(-1, Math.min(1, pan));
                if (this.rotationMode === '16d') {
                    nodes.panner2.pan.value = Math.max(-1, Math.min(1, second));
                }
                nodes.dry.gain.value = dry;
            }
            this.rotationFrame = window.requestAnimationFrame(step);
        };
        this.rotationFrame = window.requestAnimationFrame(step);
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
        const loadId = ++deck.loadId;
        this.stopDeck(deck);
        deck.loadId = loadId;
        deck.track = track;
        deck.ready = false;
        let source: PlaybackSource;
        try {
            const response = await api.play(track);
            source = response.source;
        } catch (error) {
            if (loadId === deck.loadId) {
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
                this.stopDeck(deck);
                this.callbacks.onError(error instanceof Error ? error.message : String(error));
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
        this.ensureGraph();
        if (this.context) {
            await this.context.resume();
        }
        this.cancelCrossfade();
        this.next = null;
        this.nextLoad = null;
        const oldActive = this.active;
        this.stopDeck(this.decks[oldActive]!);
        this.stopDeck(this.decks[1 - oldActive]!);
        const deck = this.decks[oldActive]!;
        this.active = oldActive;
        const loaded = await this.loadInto(deck, track);
        if (!loaded || this.disposed) {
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
        if (!deck.track) {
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

    setSpatial(settings: SpatialSettings): void {
        this.spatialDimension = Math.min(16, Math.max(0, Math.round(settings.dimension)));
        this.spatialIntensity = Math.min(1, Math.max(0, settings.intensity));
        this.spatialSpeed = Math.min(2, Math.max(0, settings.speed));
        this.spatialReverb = settings.reverb;
        this.applySpatial();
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
        if (this.rotationFrame !== null) {
            window.cancelAnimationFrame(this.rotationFrame);
            this.rotationFrame = null;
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
        this.reverbBuffers.clear();
    }
}
