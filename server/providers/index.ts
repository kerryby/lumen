import type { ProviderId, SearchResponse, Track } from '../../shared/types';
import { soundcloudProvider } from './soundcloud';
import { spotifyProvider } from './spotify';
import { vkProvider } from './vk';
import { yandexProvider } from './yandex';
import { detectYtDlp, youtubeProvider } from './youtube';
import type { MusicProvider, ProviderContext, ResolvedStream } from './types';
import { TtlCache } from './cache';

const providers: Record<ProviderId, MusicProvider> = {
    youtube: youtubeProvider,
    soundcloud: soundcloudProvider,
    spotify: spotifyProvider,
    vk: vkProvider,
    yandex: yandexProvider,
};

const searchCache = new TtlCache<Track[]>(300);
const streamCache = new TtlCache<ResolvedStream>(200);

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error: unknown) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

async function ensureAvailable(provider: ProviderId, context: ProviderContext): Promise<void> {
    if (provider === 'spotify' && (!context.spotifyClientId || !context.spotifyClientSecret)) {
        throw new Error('Spotify не настроен: укажите Client ID и Client Secret в настройках');
    }
    if (provider === 'vk' && !context.vkToken) {
        throw new Error('VK не настроен: укажите токен VK в настройках');
    }
    if (provider === 'youtube' || provider === 'spotify') {
        const version = await detectYtDlp();
        if (!version) {
            throw new Error('yt-dlp не найден в системе');
        }
    }
}

export async function searchAll(
    query: string,
    requested: ProviderId[],
    limit: number,
    context: ProviderContext,
): Promise<SearchResponse> {
    const started = Date.now();
    const unique = Array.from(new Set(requested)).filter((id): id is ProviderId => id in providers);
    const results = await Promise.allSettled(
        unique.map(async (id) => {
            const cacheKey = `${id}:${query.trim().toLowerCase()}:${limit}:${context.yandexToken ? 'auth' : 'anon'}:${context.vkToken ? 'vk' : 'anon'}`;
            const cached = searchCache.get(cacheKey);
            if (cached) {
                return { id, tracks: cached };
            }
            await ensureAvailable(id, context);
            const timeoutMs = id === 'youtube' ? 50000 : 25000;
            const tracks = await withTimeout(
                providers[id].search(query, limit, context),
                timeoutMs,
                'источник не ответил вовремя',
            );
            searchCache.set(cacheKey, tracks, 2 * 60 * 1000);
            return { id, tracks };
        }),
    );

    const tracks: Track[] = [];
    const errors: Partial<Record<ProviderId, string>> = {};
    results.forEach((result, index) => {
        const id = unique[index];
        if (!id) return;
        if (result.status === 'fulfilled') {
            tracks.push(...result.value.tracks);
        } else {
            const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
            errors[id] = reason;
        }
    });

    return { tracks, errors, tookMs: Date.now() - started };
}

export async function resolveStream(
    track: Track,
    context: ProviderContext,
    force = false,
): Promise<ResolvedStream> {
    const provider = providers[track.provider];
    if (!provider) {
        throw new Error('Неизвестный источник трека');
    }
    await ensureAvailable(track.provider, context);
    const cacheKey = `${track.provider}:${track.id}:${context.quality}:${context.yandexToken ? 'auth' : 'anon'}`;
    const cached = force ? undefined : streamCache.get(cacheKey);
    if (cached) {
        return cached;
    }
    const resolved = await withTimeout(
        provider.resolve(track, context),
        70000,
        'источник не успел подготовить поток',
    );
    const ttl = resolved.kind === 'hls' ? 10 * 60 * 1000 : 20 * 60 * 1000;
    streamCache.set(cacheKey, resolved, ttl);
    return resolved;
}

export async function topTracks(limit: number, context: ProviderContext): Promise<Track[]> {
    try {
        return await soundcloudProvider.topTracks(limit, context);
    } catch {
        return [];
    }
}

export { detectYtDlp };
