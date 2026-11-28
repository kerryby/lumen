import { spawn } from 'node:child_process';
import type { Track } from '../../shared/types';
import {
    detectYtDlp,
    resolveYtDlp,
    ytDlpCommonArgs,
    ytDlpSpawnOptions,
} from '../tools';
import { USER_AGENT } from './http';
import type { MusicProvider, ResolvedStream } from './types';
import { fetchThroughTunnel, getTunnelProxyUrl } from '../youtube-tunnel';

export { detectYtDlp } from '../tools';

interface YtDlpEntry {
    id?: string;
    title?: string;
    duration?: number | null;
    channel?: string;
    uploader?: string;
    thumbnail?: string;
    thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
    webpage_url?: string;
    url?: string;
}

interface InnerTubeTextRun {
    text?: string;
}

interface InnerTubeText {
    simpleText?: string;
    runs?: InnerTubeTextRun[];
}

interface InnerTubeVideoRenderer {
    videoId?: string;
    title?: InnerTubeText;
    ownerText?: InnerTubeText;
    longBylineText?: InnerTubeText;
    lengthText?: InnerTubeText;
    thumbnail?: { thumbnails?: Array<{ url?: string; width?: number; height?: number }> };
}

async function runYtDlp(args: string[], timeoutMs: number): Promise<string> {
    const tool = await resolveYtDlp();
    if (!tool) {
        throw new Error(
            'yt-dlp не найден. Установите его из настроек Lumen или положите yt-dlp.exe в %LOCALAPPDATA%\\Lumen\\bin',
        );
    }
    // Если сеть блокирует YouTube по SNI, yt-dlp тоже должен идти через
    // локальный туннель — иначе он упирается в тот же таймаут.
    const proxyUrl = await getTunnelProxyUrl();
    const proxyArgs = proxyUrl ? ['--proxy', proxyUrl] : [];
    return new Promise((resolve, reject) => {
        const child = spawn(
            tool.command,
            [...tool.prefixArgs, ...ytDlpCommonArgs(), ...proxyArgs, ...args],
            {
                stdio: ['ignore', 'pipe', 'pipe'],
                ...ytDlpSpawnOptions(),
            },
        );
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timeout = setTimeout(() => {
            if (!settled) {
                settled = true;
                child.kill('SIGKILL');
                reject(new Error('yt-dlp не ответил вовремя'));
            }
        }, timeoutMs);

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            stdout += chunk;
            if (stdout.length > 40 * 1024 * 1024) {
                child.kill('SIGKILL');
            }
        });
        child.stderr.on('data', (chunk: string) => {
            stderr = (stderr + chunk).slice(-4000);
        });
        child.on('error', (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            reject(
                error.message.includes('ENOENT')
                    ? new Error('yt-dlp не найден')
                    : error,
            );
        });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            if (code === 0) {
                resolve(stdout);
            } else {
                reject(new Error(stderr.trim() || `yt-dlp завершился с кодом ${code}`));
            }
        });
    });
}

function normalize(value: string): string {
    return value
        .normalize('NFKD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const NOISE_WORDS = new Set([
    'official',
    'video',
    'audio',
    'lyrics',
    'lyric',
    'music',
    'visualizer',
    'visualiser',
    'hd',
    'hq',
    '4k',
    'remaster',
    'remastered',
    'explicit',
    'topic',
    'vevo',
]);

function tokens(value: string): string[] {
    return normalize(value)
        .split(' ')
        .filter((token) => token.length > 1 && !NOISE_WORDS.has(token));
}

function cleanChannel(channel: string): string {
    return channel
        .replace(/\s*-\s*topic$/i, '')
        .replace(/\s*vevo$/i, '')
        .replace(/\s*official$/i, '')
        .trim();
}

function cleanTitle(rawTitle: string): string {
    return rawTitle
        .replace(
            /\s*[\[(](?:official\s*)?(?:music\s*)?(?:video|audio|lyrics?|visuali[sz]er|hd|hq|4k|remaster(?:ed)?|explicit)[^\])]*[\])]/gi,
            '',
        )
        .replace(/\s*\|\s*(?:official|lyrics?|audio|video).*$/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

function pickThumbnail(entry: YtDlpEntry): string | undefined {
    if (entry.thumbnails && entry.thumbnails.length > 0) {
        const sorted = [...entry.thumbnails].sort(
            (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0),
        );
        const url = sorted[0]?.url;
        if (url) return url;
    }
    if (entry.thumbnail) {
        return entry.thumbnail;
    }
    if (entry.id) {
        return `https://i.ytimg.com/vi/${entry.id}/hqdefault.jpg`;
    }
    return undefined;
}

function normalizeEntry(entry: YtDlpEntry): Track | null {
    if (!entry.id || !entry.title) {
        return null;
    }
    const channel = cleanChannel(entry.channel ?? entry.uploader ?? 'YouTube');
    let artist = channel || 'YouTube Music';
    let title = cleanTitle(entry.title);

    const prefixMatch = title.match(/^(.+?)\s+-\s+(.+)$/);
    if (prefixMatch) {
        const first = prefixMatch[1]?.trim() ?? '';
        const rest = prefixMatch[2]?.trim() ?? '';
        const genericChannel = !channel || /^(youtube|youtube music|various artists|music)$/i.test(channel);
        if (genericChannel || normalize(first).includes(normalize(artist))) {
            artist = first || artist;
            title = rest || title;
        }
    }

    return {
        key: `youtube:${entry.id}`,
        provider: 'youtube',
        id: entry.id,
        title: title || entry.title,
        artist,
        durationMs: Math.max(0, Math.round((entry.duration ?? 0) * 1000)),
        artworkUrl: pickThumbnail(entry),
        sourceUrl: entry.webpage_url ?? `https://www.youtube.com/watch?v=${entry.id}`,
        quality: 'YouTube · Opus',
    };
}

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const INNERTUBE_CLIENT = {
    clientName: 'WEB',
    clientVersion: '2.20241126.01.00',
    hl: 'en',
    gl: 'US',
};

function readInnerTubeText(value: InnerTubeText | undefined): string {
    if (!value) return '';
    if (value.simpleText) return value.simpleText;
    return (value.runs ?? []).map((run) => run.text ?? '').join('');
}

function readDurationMs(value: string): number {
    if (!value) return 0;
    const parts = value.split(':').map((part) => Number(part.trim()));
    if (parts.length === 0 || parts.some((part) => !Number.isFinite(part))) {
        return 0;
    }
    let seconds = 0;
    for (const part of parts) {
        seconds = seconds * 60 + part;
    }
    return Math.max(0, Math.round(seconds * 1000));
}

function collectVideoRenderers(payload: unknown, limit: number): InnerTubeVideoRenderer[] {
    const found: InnerTubeVideoRenderer[] = [];
    const visit = (node: unknown): void => {
        if (found.length >= limit || !node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (const item of node) visit(item);
            return;
        }
        const record = node as Record<string, unknown>;
        const renderer = record.videoRenderer;
        if (renderer && typeof renderer === 'object') {
            found.push(renderer as InnerTubeVideoRenderer);
            if (found.length >= limit) return;
        }
        for (const value of Object.values(record)) visit(value);
    };
    visit(payload);
    return found;
}

/**
 * Поиск через InnerTube (тот же API, что у music.youtube.com).
 * Отвечает за ~0,5–1 с вместо 5–10 с у yt-dlp и не требует VPN.
 */
async function innertubeSearch(query: string, limit: number): Promise<Track[]> {
    const response = await fetchThroughTunnel(
        `https://www.youtube.com/youtubei/v1/search?key=${INNERTUBE_KEY}&prettyPrint=false`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': USER_AGENT,
                'Accept-Language': 'en-US,en;q=0.9',
                Origin: 'https://www.youtube.com',
                Referer: 'https://www.youtube.com/',
                'X-YouTube-Client-Name': '1',
                'X-YouTube-Client-Version': INNERTUBE_CLIENT.clientVersion,
            },
            body: JSON.stringify({ context: { client: INNERTUBE_CLIENT }, query }),
            signal: AbortSignal.timeout(8000),
        },
    );
    if (!response.ok) {
        throw new Error(`YouTube ответил HTTP ${response.status}`);
    }
    const payload = (await response.json()) as unknown;
    const tracks: Track[] = [];
    for (const renderer of collectVideoRenderers(payload, Math.max(limit * 3, 12))) {
        if (!renderer.videoId) continue;
        const durationMs = readDurationMs(readInnerTubeText(renderer.lengthText));
        // Нулевая длительность — прямой эфир или премьера: звука там нет.
        if (durationMs <= 0) continue;
        const entry: YtDlpEntry = {
            id: renderer.videoId,
            title: readInnerTubeText(renderer.title),
            duration: durationMs / 1000,
            channel: readInnerTubeText(renderer.ownerText) || readInnerTubeText(renderer.longBylineText),
            thumbnails: renderer.thumbnail?.thumbnails,
        };
        const track = normalizeEntry(entry);
        if (track) {
            tracks.push(track);
        }
        if (tracks.length >= limit) break;
    }
    return tracks;
}

async function searchWithYtDlp(query: string, limit: number): Promise<Track[]> {
    const stdout = await runYtDlp(
        [
            `ytsearch${Math.max(1, Math.min(limit, 25))}:${query}`,
            '--flat-playlist',
            '--dump-json',
            '--no-warnings',
            '--no-playlist',
            '--socket-timeout',
            '15',
        ],
        45000,
    );
    const tracks: Track[] = [];
    for (const line of stdout.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
            const entry = JSON.parse(trimmed) as YtDlpEntry;
            const track = normalizeEntry(entry);
            // Нулевая длительность у yt-dlp — признак недоступного видео:
            // открыть его всё равно не получится, лучше не показывать в поиске.
            if (track && track.durationMs > 0) {
                tracks.push(track);
            }
        } catch {
            // yt-dlp иногда пишет предупреждения в stdout — пропускаем не-JSON строки
        }
    }
    return tracks;
}

const SEARCH_TTL_MS = 5 * 60 * 1000;
const searchCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

function rememberSearch(key: string, tracks: Track[]): void {
    if (tracks.length === 0) return;
    if (searchCache.size >= 100) {
        const oldest = searchCache.keys().next().value;
        if (oldest) searchCache.delete(oldest);
    }
    searchCache.set(key, { tracks, expiresAt: Date.now() + SEARCH_TTL_MS });
}

async function search(query: string, limit: number): Promise<Track[]> {
    const key = `${query.trim().toLowerCase()}:${limit}`;
    const cached = searchCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.tracks;
    }

    let tracks: Track[] = [];
    const startedAt = Date.now();
    try {
        tracks = await innertubeSearch(query, limit);
    } catch (error) {
        if (process.env.LUMEN_DEBUG) {
            console.warn('[youtube] InnerTube search failed:', error);
        }
        tracks = [];
    }
    if (process.env.LUMEN_DEBUG) {
        console.log(
            `[youtube] InnerTube: ${tracks.length} tracks за ${Date.now() - startedAt} мс`,
        );
    }

    if (tracks.length === 0) {
        const fallbackStartedAt = Date.now();
        tracks = await searchWithYtDlp(query, limit);
        if (process.env.LUMEN_DEBUG) {
            console.log(
                `[youtube] yt-dlp search: ${tracks.length} tracks за ${Date.now() - fallbackStartedAt} мс`,
            );
        }
    }

    rememberSearch(key, tracks);
    return tracks;
}

// Разные клиенты YouTube отдают разные ссылки: одна может работать,
// другая — отвечать 403/503 или отдавать данные по несколько байт в секунду.
// `default` — самый быстрый рабочий вариант, дальше идут запасные.
const AUDIO_CLIENTS = ['default', 'tv_embedded', 'android_vr'] as const;
const YTDLP_STREAM_TIMEOUT_MS = 10000;
const STREAM_PROBE_TIMEOUT_MS = 3500;
const STREAM_PROBE_BYTES = 4 * 1024;
const STREAM_URL_TTL_MS = 20 * 60 * 1000;
const streamUrlCache = new Map<string, { url: string; expiresAt: number }>();
const streamUrlRequests = new Map<string, Promise<string>>();

function rememberStreamUrl(videoId: string, url: string): void {
    if (streamUrlCache.size >= 200) {
        const oldest = streamUrlCache.keys().next().value;
        if (oldest) streamUrlCache.delete(oldest);
    }
    streamUrlCache.set(videoId, { url, expiresAt: Date.now() + STREAM_URL_TTL_MS });
}

async function resolveAudioUrl(videoId: string): Promise<string> {
    const cached = streamUrlCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.url;
    }
    const inflight = streamUrlRequests.get(videoId);
    if (inflight) {
        return inflight;
    }

    const request = (async () => {
        let lastError = 'yt-dlp не вернул ссылку на аудио';
        for (const client of AUDIO_CLIENTS) {
            const attemptStarted = Date.now();
            try {
                const args = [
                    '-f',
                    'bestaudio/best',
                    '--no-playlist',
                    '--no-warnings',
                    '--socket-timeout',
                    '10',
                    '-g',
                    `https://www.youtube.com/watch?v=${videoId}`,
                ];
                if (client !== 'default') {
                    args.push('--extractor-args', `youtube:player_client=${client}`);
                }
                const stdout = await runYtDlp(args, YTDLP_STREAM_TIMEOUT_MS);
                const url = stdout
                    .split('\n')
                    .map((line) => line.trim())
                    .find((line) => line.startsWith('http'));
                if (!url) {
                    continue;
                }
                if (await isPlayable(url)) {
                    rememberStreamUrl(videoId, url);
                    if (process.env.LUMEN_DEBUG) {
                        console.log(
                            `[youtube] ${videoId}: поток через ${client} за ${Date.now() - attemptStarted} мс`,
                        );
                    }
                    return url;
                }
                lastError = `YouTube не отдал рабочий поток (${client})`;
            } catch (error) {
                lastError = error instanceof Error ? error.message : String(error);
            }
            if (process.env.LUMEN_DEBUG) {
                console.log(
                    `[youtube] ${videoId}: ${client} не подошёл за ${Date.now() - attemptStarted} мс — ${lastError}`,
                );
            }
        }
        throw new Error(lastError);
    })();

    streamUrlRequests.set(videoId, request);
    try {
        return await request;
    } finally {
        streamUrlRequests.delete(videoId);
    }
}

// Проверяем не только код ответа: «битая» ссылка может ответить 206,
// а потом отдавать по паре килобайт в секунду. Читаем начало потока.
async function isPlayable(url: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STREAM_PROBE_TIMEOUT_MS);
    try {
        const response = await fetchThroughTunnel(url, {
            headers: {
                'User-Agent': USER_AGENT,
                Accept: '*/*',
                Range: `bytes=0-${STREAM_PROBE_BYTES * 4 - 1}`,
            },
            redirect: 'follow',
            signal: controller.signal,
        });
        if (!response.ok || !response.body) {
            return false;
        }
        const reader = response.body.getReader();
        let received = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                received += value?.byteLength ?? 0;
                if (received >= STREAM_PROBE_BYTES) break;
            }
        } finally {
            await reader.cancel().catch(() => undefined);
        }
        return received >= STREAM_PROBE_BYTES;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

async function resolveCandidate(candidate: Track): Promise<ResolvedStream> {
    const url = await resolveAudioUrl(candidate.id);
    return { kind: 'file', url, quality: 'Opus' };
}

async function resolve(track: Track): Promise<ResolvedStream> {
    try {
        return await resolveCandidate(track);
    } catch {
        // Видео могли удалить, ограничить по региону или оно не отдаёт звук —
        // ищем другую загрузку той же песни и проверяем её поток.
        return resolveByQueryStream(track.artist, track.title, track.durationMs);
    }
}

function scoreCandidate(candidate: Track, artist: string, title: string, durationMs: number): number {
    let score = 0;
    const artistTokens = tokens(artist);
    const titleTokens = tokens(title);
    const candidateText = normalize(`${candidate.title} ${candidate.artist}`);
    const candidateArtist = normalize(candidate.artist);
    const candidateTitle = normalize(candidate.title);

    for (const token of artistTokens) {
        if (candidateText.includes(token)) score += 3;
    }
    for (const token of titleTokens) {
        if (candidateTitle.includes(token)) score += 2;
    }
    if (artistTokens.length > 0 && artistTokens.every((token) => candidateArtist.includes(token))) {
        score += 5;
    }
    if (durationMs > 0 && candidate.durationMs > 0) {
        const diff = Math.abs(candidate.durationMs - durationMs);
        score -= diff / 4000;
        if (diff > 45000) score -= 20;
    }
    if (/vevo|official/i.test(candidate.artist)) score -= 1;
    return score;
}

function rankCandidates(
    candidates: Track[],
    artist: string,
    title: string,
    durationMs: number,
): Track[] {
    return candidates
        .filter(
            (candidate) =>
                durationMs <= 0 ||
                candidate.durationMs <= 0 ||
                Math.abs(candidate.durationMs - durationMs) <= 60000,
        )
        .map((candidate) => ({
            candidate,
            score: scoreCandidate(candidate, artist, title, durationMs),
        }))
        .sort((a, b) => b.score - a.score)
        .map((item) => item.candidate);
}

function hasFreshStreamUrl(videoId: string): boolean {
    const cached = streamUrlCache.get(videoId);
    return Boolean(cached && cached.expiresAt > Date.now());
}

export async function resolveByQueryStream(
    artist: string,
    title: string,
    durationMs: number,
): Promise<ResolvedStream> {
    const query = `${artist} ${title}`.trim();
    const candidates = await search(query, 8);
    if (candidates.length === 0) {
        throw new Error('YouTube Music не нашёл этот трек');
    }
    const ranked = rankCandidates(candidates, artist, title, durationMs);
    if (ranked.length === 0) {
        throw new Error('YouTube Music не нашёл подходящую версию трека');
    }

    // Если первый трек из поиска уже подготовлен, а среди кандидатов есть
    // тот же ролик, играем его без повторного запуска yt-dlp.
    const cached = ranked.find((candidate) => hasFreshStreamUrl(candidate.id));
    const ordered = cached ? [cached, ...ranked.filter((candidate) => candidate !== cached)] : ranked;

    let lastError: unknown = null;
    for (const candidate of ordered.slice(0, 4)) {
        try {
            return await resolveCandidate(candidate);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError instanceof Error
        ? lastError
        : new Error('YouTube Music не отдал поток');
}

export const youtubeProvider: MusicProvider & {
    resolveByQueryStream: typeof resolveByQueryStream;
    detect: typeof detectYtDlp;
} = {
    id: 'youtube',
    search: (query, limit) => search(query, limit),
    resolve,
    resolveByQueryStream,
    detect: detectYtDlp,
};
