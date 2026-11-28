import type { AudioQuality, Track } from '../../shared/types';
import { fetchWithTimeout, USER_AGENT } from './http';
import type { MusicProvider, ProviderContext, ResolvedStream } from './types';
import { detectYtDlp, resolveByQueryStream } from './youtube';

interface YandexArtist {
    id?: number;
    name?: string;
}

interface YandexAlbum {
    title?: string;
    coverUri?: string;
}

interface YandexTrack {
    id: number | string;
    title?: string;
    artists?: YandexArtist[];
    albums?: YandexAlbum[];
    durationMs?: number;
    coverUri?: string;
}

interface YandexSearchResult {
    result?: {
        tracks?: { results?: YandexTrack[] };
        best?: { type?: string; result?: { id?: number; name?: string; coverUri?: string } };
    };
}

interface YandexArtistTracks {
    result?: { tracks?: YandexTrack[] };
}

interface YandexDownloadInfo {
    result?: Array<{
        codec?: string;
        bitrateInKbps?: number;
        preview?: boolean;
        downloadInfoUrl?: string;
    }>;
}

function yandexHeaders(context: ProviderContext): Record<string, string> {
    const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        'X-Yandex-Music-Client': 'YandexMusicDesktop/5.36.0',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
    };
    if (context.yandexToken) {
        headers.Authorization = `OAuth ${context.yandexToken}`;
    }
    return headers;
}

async function yandexRequest(
    path: string,
    context: ProviderContext,
    params: Record<string, string | number> = {},
): Promise<Response> {
    const url = new URL(path, 'https://api.music.yandex.net');
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, String(value));
    }
    const response = await fetchWithTimeout(url.toString(), { headers: yandexHeaders(context) }, 15000);
    if (response.status === 401) {
        throw new Error('токен Яндекс.Музыки недействителен');
    }
    if (response.status === 403) {
        throw new Error('Яндекс.Музыка отклонила запрос');
    }
    if (!response.ok) {
        throw new Error(`Яндекс.Музыка ответила HTTP ${response.status}`);
    }
    return response;
}

function coverUrl(uri: string | undefined, size = 600): string | undefined {
    if (!uri) {
        return undefined;
    }
    const withSize = uri.replace('%%', `${size}x${size}`);
    return withSize.startsWith('http') ? withSize : `https://${withSize}`;
}

function normalizeTrack(track: YandexTrack, context: ProviderContext): Track | null {
    if (!track.id || !track.title) {
        return null;
    }
    const artist =
        (track.artists ?? [])
            .map((item) => item.name?.trim())
            .filter((name): name is string => Boolean(name))
            .join(', ') || 'Яндекс.Музыка';
    const album = track.albums?.[0];
    return {
        key: `yandex:${track.id}`,
        provider: 'yandex',
        id: String(track.id),
        title: track.title,
        artist,
        album: album?.title,
        durationMs: track.durationMs ?? 0,
        artworkUrl: coverUrl(track.coverUri ?? album?.coverUri),
        sourceUrl: `https://music.yandex.ru/track/${track.id}`,
        quality: context.yandexToken ? 'MP3 320 / FLAC' : 'через YouTube Music',
    };
}

function normalizeName(value: string): string {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

async function artistTracks(
    artistId: number,
    limit: number,
    context: ProviderContext,
): Promise<Track[]> {
    const response = await yandexRequest(`/artists/${artistId}/tracks`, context, {
        page: 0,
        pageSize: limit,
    });
    const data = (await response.json()) as YandexArtistTracks;
    return (data.result?.tracks ?? [])
        .map((track) => normalizeTrack(track, context))
        .filter((track): track is Track => track !== null);
}

async function search(query: string, limit: number, context: ProviderContext): Promise<Track[]> {
    const response = await yandexRequest('/search', context, {
        text: query,
        type: 'track',
        page: 0,
        nocorrect: 'false',
    });
    const data = (await response.json()) as YandexSearchResult;
    const tracks = (data.result?.tracks?.results ?? [])
        .map((track) => normalizeTrack(track, context))
        .filter((track): track is Track => track !== null);

    const best = data.result?.best;
    const bestArtistId = best?.type === 'artist' ? best.result?.id : undefined;
    const bestName = best?.result?.name;
    if (
        bestArtistId &&
        bestName &&
        normalizeName(query).includes(normalizeName(bestName)) &&
        normalizeName(bestName).length > 0
    ) {
        try {
            const popular = await artistTracks(bestArtistId, Math.min(limit, 10), context);
            const seen = new Set<string>();
            return [...popular, ...tracks]
                .filter((track) => {
                    if (seen.has(track.key)) return false;
                    seen.add(track.key);
                    return true;
                })
                .slice(0, limit);
        } catch {
            // если треки артиста не отдались, остаются обычные результаты поиска
        }
    }
    return tracks.slice(0, limit);
}

function parseDownloadInfo(xml: string): { host: string; path: string } | null {
    const host = xml.match(/<host>([^<]+)<\/host>/)?.[1];
    const xmlPath = xml.match(/<path>([^<]+)<\/path>/)?.[1];
    if (!host || !xmlPath) {
        return null;
    }
    return { host: host.trim(), path: xmlPath.trim() };
}

function pickDownload(
    items: NonNullable<YandexDownloadInfo['result']>,
    quality: AudioQuality,
): NonNullable<YandexDownloadInfo['result']>[number] | undefined {
    const rank = (item: NonNullable<YandexDownloadInfo['result']>[number]): number => {
        const bitrate = item.bitrateInKbps ?? 0;
        if (item.codec === 'flac') return 1000 + bitrate;
        if (quality === 'normal') return 200 + bitrate;
        return bitrate;
    };
    const playable = items.filter((item) => !item.preview);
    return [...playable].sort((a, b) => rank(b) - rank(a))[0];
}

const MIME_BY_CODEC: Record<string, string> = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    aac: 'audio/aac',
    'he-aac': 'audio/aac',
};

async function resolveNative(track: Track, context: ProviderContext): Promise<ResolvedStream> {
    const qualities: Array<AudioQuality | null> =
        context.quality === 'best'
            ? ['best', 'high', 'normal', null]
            : [context.quality, null];

    let lastError = 'Яндекс.Музыка не отдала поток';
    for (const quality of qualities) {
        const params: Record<string, string | number> = {};
        if (quality === 'best') {
            params.quality = 'lossless';
        }
        try {
            const response = await yandexRequest(
                `/tracks/${encodeURIComponent(track.id)}/download-info`,
                context,
                params,
            );
            const data = (await response.json()) as YandexDownloadInfo;
            const items = data.result ?? [];
            if (items.length === 0) {
                continue;
            }
            const chosen = pickDownload(items, context.quality);
            if (!chosen?.downloadInfoUrl) {
                continue;
            }
            const infoXml = await fetchWithTimeout(
                chosen.downloadInfoUrl,
                { headers: { 'User-Agent': USER_AGENT } },
                15000,
            ).then((res) => res.text());
            const info = parseDownloadInfo(infoXml);
            if (!info) {
                continue;
            }
            const codec = chosen.codec ?? 'mp3';
            return {
                kind: 'file',
                url: `https://${info.host}${info.path}`,
                mimeType: MIME_BY_CODEC[codec] ?? 'audio/mpeg',
                quality: `${codec.toUpperCase()} ${chosen.bitrateInKbps ?? ''}`.trim(),
            };
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
        }
    }
    throw new Error(lastError);
}

async function resolve(track: Track, context: ProviderContext): Promise<ResolvedStream> {
    let nativeError = '';
    if (context.yandexToken) {
        try {
            return await resolveNative(track, context);
        } catch (error) {
            nativeError = error instanceof Error ? error.message : String(error);
        }
    }

    // Без токена (или если трек недоступен) играем эту же песню
    // из YouTube Music — целиком, а не 30-секундное превью.
    try {
        if (!(await detectYtDlp())) {
            throw new Error('yt-dlp не найден. Установите его командой yarn tools');
        }
        return await resolveByQueryStream(track.artist, track.title, track.durationMs);
    } catch (error) {
        const fallbackError = error instanceof Error ? error.message : String(error);
        const prefix = nativeError ? `Яндекс.Музыка: ${nativeError}; ` : '';
        throw new Error(`${prefix}YouTube Music: ${fallbackError}`);
    }
}

export const yandexProvider: MusicProvider = {
    id: 'yandex',
    search,
    resolve,
};
