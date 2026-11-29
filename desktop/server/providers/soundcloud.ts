import type { Track } from '../../shared/types';
import { fetchJson, fetchText, USER_AGENT } from './http';
import type { MusicProvider, ProviderContext, ResolvedStream } from './types';

interface SoundCloudUser {
    username: string;
    avatar_url?: string | null;
}

interface SoundCloudTranscoding {
    url: string;
    preset?: string;
    quality?: string;
    format?: { protocol?: string; mime_type?: string };
}

interface SoundCloudTrack {
    id: number;
    title: string;
    user?: SoundCloudUser;
    artwork_url?: string | null;
    duration: number;
    full_duration?: number;
    streamable?: boolean;
    policy?: string;
    permalink_url?: string;
    publisher_metadata?: { artist?: string; album_title?: string } | null;
    media?: { transcodings?: SoundCloudTranscoding[] };
    track_authorization?: string;
}

interface SoundCloudSearchResponse {
    collection?: SoundCloudTrack[];
}

interface SoundCloudStreamResponse {
    url?: string;
    preset?: string;
    quality?: string;
}

let autoClientId: { value: string; expiresAt: number } | null = null;
let clientIdPromise: Promise<string> | null = null;

// Резервные публичные Client ID. SoundCloud периодически блокирует
// основной домен по регионам, и тогда client_id невозможно достать
// из главной страницы. Каждый кандидат проверяется реальным запросом,
// поэтому нерабочие/устаревшие ID просто пропускаются.
const FALLBACK_CLIENT_IDS = [
    'KKzJxmw11tYpCs6T24P4uUYhqmjalG6M',
    'a3e059563d7fd3372b49b37f00a00bcf',
    'iZIs9mchVcX5lhVRyQGGAYlNPVldzAoX',
    '2t9loNQH90kzJcsFCODdigxfp325aq4KE',
    'p5F8sIiHU4qTS8jxhLwLL5pG7GXKk4hH',
];

function invalidateAutoClientId(): void {
    autoClientId = null;
}

async function isValidClientId(clientId: string): Promise<boolean> {
    try {
        const url = new URL('https://api-v2.soundcloud.com/search/tracks');
        url.searchParams.set('q', 'test');
        url.searchParams.set('limit', '1');
        url.searchParams.set('client_id', clientId);
        const response = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json; charset=utf-8' },
            signal: AbortSignal.timeout(10000),
        });
        return response.ok;
    } catch {
        return false;
    }
}

async function discoverClientId(): Promise<string> {
    if (autoClientId && autoClientId.expiresAt > Date.now()) {
        return autoClientId.value;
    }
    if (clientIdPromise) {
        return clientIdPromise;
    }
    clientIdPromise = (async () => {
        const candidates: string[] = [];

        // Основной путь: вытащить client_id из JS-бандла главной страницы.
        try {
            const html = await fetchText(
                'https://soundcloud.com/',
                {
                    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9' },
                },
                8000,
            );
            const assets = Array.from(
                html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g),
                (match) => match[1],
            ).filter((url): url is string => Boolean(url));

            await Promise.allSettled(
                assets.slice(0, 12).map(async (url) => {
                    try {
                        const script = await fetchText(
                            url,
                            { headers: { 'User-Agent': USER_AGENT } },
                            15000,
                        );
                        const match = script.match(
                            /client_id\s*[:=]\s*["']([A-Za-z0-9]{20,})["']/,
                        );
                        if (match?.[1] && !candidates.includes(match[1])) {
                            candidates.push(match[1]);
                        }
                    } catch {
                        // один недоступный бандл не должен ломать поиск
                    }
                }),
            );
        } catch {
            // главная страница заблокирована — ниже используем резервный список
        }

        for (const candidate of FALLBACK_CLIENT_IDS) {
            if (!candidates.includes(candidate)) {
                candidates.push(candidate);
            }
        }

        for (const candidate of candidates) {
            if (await isValidClientId(candidate)) {
                autoClientId = { value: candidate, expiresAt: Date.now() + 12 * 60 * 60 * 1000 };
                return candidate;
            }
        }

        throw new Error('не удалось определить Client ID SoundCloud');
    })();
    try {
        return await clientIdPromise;
    } finally {
        clientIdPromise = null;
    }
}

async function soundcloudApi(
    path: string,
    context: ProviderContext,
    params: Record<string, string | number> = {},
): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const clientId = context.soundcloudClientId ?? (await discoverClientId());
        const url = new URL(path, 'https://api-v2.soundcloud.com');
        for (const [key, value] of Object.entries(params)) {
            url.searchParams.set(key, String(value));
        }
        url.searchParams.set('client_id', clientId);
        const response = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json; charset=utf-8' },
            signal: AbortSignal.timeout(15000),
        });
        if (response.status === 401 || response.status === 403) {
            if (context.soundcloudClientId) {
                throw new Error('SoundCloud отклонил указанный Client ID');
            }
            invalidateAutoClientId();
            if (attempt === 0) {
                continue;
            }
        }
        if (!response.ok) {
            throw new Error(`SoundCloud ответил HTTP ${response.status}`);
        }
        return response;
    }
    throw new Error('SoundCloud недоступен');
}

function upgradeArtwork(url: string | null | undefined): string | undefined {
    if (!url) {
        return undefined;
    }
    return url.replace('-large.', '-t500x500.').replace('-crop.', '-t500x500.');
}

function qualityLabel(track: SoundCloudTrack): string {
    const preset = track.media?.transcodings?.find((item) => item.preset)?.preset ?? '';
    const bitrate = preset.match(/(\d+)/)?.[1];
    if (bitrate) {
        return `AAC ${bitrate} кбит/с`;
    }
    return 'AAC';
}

function normalizeTrack(track: SoundCloudTrack): Track | null {
    // SNIP — это 30-секундный отрывок, BLOCK — запрет воспроизведения.
    // В выдаче оставляем только треки, которые SoundCloud отдаёт целиком.
    if (
        !track.id ||
        !track.title ||
        track.streamable === false ||
        track.policy === 'BLOCK' ||
        track.policy === 'SNIP'
    ) {
        return null;
    }
    const artist =
        track.publisher_metadata?.artist?.trim() ||
        track.user?.username?.trim() ||
        'SoundCloud';
    return {
        key: `soundcloud:${track.id}`,
        provider: 'soundcloud',
        id: String(track.id),
        title: track.title,
        artist,
        album: track.publisher_metadata?.album_title,
        durationMs: track.full_duration ?? track.duration ?? 0,
        artworkUrl: upgradeArtwork(track.artwork_url ?? track.user?.avatar_url),
        sourceUrl: track.permalink_url,
        quality: qualityLabel(track),
    };
}

async function search(query: string, limit: number, context: ProviderContext): Promise<Track[]> {
    const response = await soundcloudApi('/search/tracks', context, {
        q: query,
        limit,
        offset: 0,
        linked_partitioning: 1,
    });
    const data = (await response.json()) as SoundCloudSearchResponse;
    return (data.collection ?? [])
        .map(normalizeTrack)
        .filter((track): track is Track => track !== null);
}

async function resolve(track: Track, context: ProviderContext): Promise<ResolvedStream> {
    const response = await soundcloudApi(`/tracks/${encodeURIComponent(track.id)}`, context);
    const data = (await response.json()) as SoundCloudTrack;
    if (data.streamable === false || data.policy === 'BLOCK' || data.policy === 'SNIP') {
        throw new Error('SoundCloud не разрешает воспроизведение этого трека целиком');
    }
    const transcodings = data.media?.transcodings ?? [];
    if (transcodings.length === 0) {
        throw new Error('SoundCloud не вернул варианты потока');
    }

    const ordered = [...transcodings].sort((a, b) => {
        const rank = (item: SoundCloudTranscoding): number => {
            const preset = item.preset ?? '';
            if (preset.includes('hq') || preset.includes('256')) return 3;
            if (preset.includes('sq') || preset.includes('160')) return 2;
            return 1;
        };
        return rank(b) - rank(a);
    });

    let lastError = 'SoundCloud не отдал поток';
    let encryptedOnly = true;
    for (const transcoding of ordered) {
        if (transcoding.format?.protocol?.includes('encrypted')) {
            continue;
        }
        encryptedOnly = false;
        const clientId = context.soundcloudClientId ?? (await discoverClientId());
        try {
            const url = new URL(transcoding.url);
            url.searchParams.set('client_id', clientId);
            if (data.track_authorization) {
                url.searchParams.set('track_authorization', data.track_authorization);
            }
            const stream = await fetchJson<SoundCloudStreamResponse>(url.toString(), {
                headers: { 'User-Agent': USER_AGENT },
            });
            if (stream.url) {
                // Транскодинг может быть как HLS, так и обычным progressive-файлом.
                const protocol = transcoding.format?.protocol;
                const hls =
                    protocol === 'hls' || /\.m3u8(?:[?#]|$)/i.test(stream.url);
                return {
                    kind: hls ? 'hls' : 'file',
                    url: stream.url,
                    mimeType:
                        transcoding.format?.mime_type ??
                        (hls ? 'application/vnd.apple.mpegurl' : 'audio/mpeg'),
                    quality: transcoding.preset ?? transcoding.quality,
                };
            }
        } catch (error) {
            lastError = error instanceof Error ? error.message : String(error);
        }
    }
    if (encryptedOnly) {
        throw new Error('SoundCloud предоставил только защищённые DRM-потоки, которые не поддерживаются');
    }
    throw new Error(`SoundCloud не отдал поток (${lastError})`);
}

async function topTracks(limit: number, context: ProviderContext): Promise<Track[]> {
    const response = await soundcloudApi('/charts', context, {
        kind: 'top',
        genre: 'soundcloud:genres:all-music',
        limit,
    });
    const data = (await response.json()) as { collection?: Array<{ track?: SoundCloudTrack }> };
    return (data.collection ?? [])
        .map((item) => (item.track ? normalizeTrack(item.track) : null))
        .filter((track): track is Track => track !== null);
}

export const soundcloudProvider: MusicProvider & { topTracks: typeof topTracks } = {
    id: 'soundcloud',
    search,
    resolve,
    topTracks,
};
