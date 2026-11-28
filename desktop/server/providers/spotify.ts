import type { Track } from '../../shared/types';
import { sha256Hex } from '../security';
import { fetchWithTimeout } from './http';
import type { MusicProvider, ProviderContext, ResolvedStream } from './types';
import { detectYtDlp, resolveByQueryStream } from './youtube';

interface SpotifyImage {
    url: string;
    width?: number;
    height?: number;
}

interface SpotifyArtist {
    name: string;
}

interface SpotifyTrack {
    id: string;
    name: string;
    artists?: SpotifyArtist[];
    album?: { name?: string; images?: SpotifyImage[] };
    duration_ms?: number;
    external_urls?: { spotify?: string };
}

interface SpotifySearchResponse {
    tracks?: { items?: SpotifyTrack[] };
}

interface SpotifyTokenResponse {
    access_token?: string;
    token_type?: string;
    expires_in?: number;
}

interface DeezerArtist {
    name?: string;
}

interface DeezerAlbum {
    title?: string;
    cover_big?: string;
    cover_medium?: string;
}

interface DeezerTrack {
    id?: number;
    title?: string;
    duration?: number;
    link?: string;
    artist?: DeezerArtist;
    album?: DeezerAlbum;
}

interface DeezerSearchResponse {
    data?: DeezerTrack[];
    error?: { message?: string };
}

interface ItunesTrack {
    trackId?: number;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    trackTimeMillis?: number;
    artworkUrl100?: string;
    trackViewUrl?: string;
}

interface ItunesSearchResponse {
    results?: ItunesTrack[];
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function credentials(context: ProviderContext): { clientId: string; clientSecret: string } | null {
    if (!context.spotifyClientId || !context.spotifyClientSecret) {
        return null;
    }
    return { clientId: context.spotifyClientId, clientSecret: context.spotifyClientSecret };
}

async function getToken(context: ProviderContext, force = false): Promise<string> {
    const keys = credentials(context);
    if (!keys) {
        throw new Error('Spotify не настроен: укажите Client ID и Client Secret в настройках');
    }
    const { clientId, clientSecret } = keys;
    const cacheKey = sha256Hex(`${clientId}:${clientSecret}`);
    const cached = tokenCache.get(cacheKey);
    if (!force && cached && cached.expiresAt > Date.now()) {
        return cached.token;
    }
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const response = await fetchWithTimeout(
        'https://accounts.spotify.com/api/token',
        {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: 'grant_type=client_credentials',
        },
        15000,
    );
    if (!response.ok) {
        if (response.status === 400 || response.status === 401) {
            throw new Error('Spotify отклонил Client ID или Client Secret');
        }
        throw new Error(`Spotify не выдал токен (HTTP ${response.status})`);
    }
    const data = (await response.json()) as SpotifyTokenResponse;
    if (!data.access_token) {
        throw new Error('Spotify вернул пустой токен');
    }
    const ttl = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
    tokenCache.set(cacheKey, { token: data.access_token, expiresAt: Date.now() + ttl });
    return data.access_token;
}

function pickImage(images: SpotifyImage[] | undefined): string | undefined {
    if (!images || images.length === 0) {
        return undefined;
    }
    const preferred = images.find((image) => (image.width ?? 0) >= 300 && (image.width ?? 0) <= 640);
    return preferred?.url ?? images[0]?.url;
}

function mapSpotifyTracks(data: SpotifySearchResponse): Track[] {
    return (data.tracks?.items ?? []).flatMap((item): Track[] => {
        if (!item.id || !item.name) {
            return [];
        }
        const artist =
            (item.artists ?? [])
                .map((entry) => entry.name?.trim())
                .filter((name): name is string => Boolean(name))
                .join(', ') || 'Spotify';
        return [
            {
                key: `spotify:${item.id}`,
                provider: 'spotify',
                id: item.id,
                title: item.name,
                artist,
                album: item.album?.name,
                durationMs: item.duration_ms ?? 0,
                artworkUrl: pickImage(item.album?.images),
                sourceUrl: item.external_urls?.spotify,
                quality: 'Spotify → YouTube Music',
            },
        ];
    });
}

async function searchSpotify(
    query: string,
    limit: number,
    context: ProviderContext,
): Promise<Track[]> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const token = await getToken(context, attempt > 0);
        const url = new URL('https://api.spotify.com/v1/search');
        url.searchParams.set('q', query);
        url.searchParams.set('type', 'track');
        url.searchParams.set('limit', String(Math.max(1, Math.min(limit, 20))));
        url.searchParams.set('market', 'US');
        const response = await fetchWithTimeout(url.toString(), {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
        if (response.status === 401 && attempt === 0) {
            continue;
        }
        if (response.status === 429) {
            throw new Error('Spotify временно ограничил запросы, попробуйте позже');
        }
        if (!response.ok) {
            throw new Error(`Spotify ответил HTTP ${response.status}`);
        }
        return mapSpotifyTracks((await response.json()) as SpotifySearchResponse);
    }
    throw new Error('Spotify недоступен');
}

// Spotify официально не работает в России, а без собственных ключей
// Developer Dashboard поиск через api.spotify.com недоступен. Чтобы
// источник не отключался, берём метаданные из открытых каталогов,
// а полный звук всё равно играем через YouTube Music.
async function searchDeezer(query: string, limit: number): Promise<Track[]> {
    const url = new URL('https://api.deezer.com/search');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', String(Math.max(1, Math.min(limit, 25))));
    const response = await fetchWithTimeout(
        url.toString(),
        { headers: { Accept: 'application/json' } },
        15000,
    );
    if (!response.ok) {
        throw new Error(`Deezer ответил HTTP ${response.status}`);
    }
    const data = (await response.json()) as DeezerSearchResponse;
    if (data.error) {
        throw new Error(data.error.message ?? 'Deezer вернул ошибку');
    }
    return (data.data ?? []).flatMap((item): Track[] => {
        if (!item.id || !item.title) {
            return [];
        }
        return [
            {
                key: `spotify:deezer:${item.id}`,
                provider: 'spotify',
                id: String(item.id),
                title: item.title,
                artist: item.artist?.name?.trim() || 'Deezer',
                album: item.album?.title,
                durationMs: Math.max(0, (item.duration ?? 0) * 1000),
                artworkUrl: item.album?.cover_big ?? item.album?.cover_medium,
                sourceUrl: item.link,
                quality: 'Deezer → YouTube Music',
            },
        ];
    });
}

async function searchItunes(query: string, limit: number): Promise<Track[]> {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', query);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('country', 'US');
    url.searchParams.set('limit', String(Math.max(1, Math.min(limit, 25))));
    const response = await fetchWithTimeout(
        url.toString(),
        { headers: { Accept: 'application/json' } },
        15000,
    );
    if (!response.ok) {
        throw new Error(`Apple Music ответил HTTP ${response.status}`);
    }
    const data = (await response.json()) as ItunesSearchResponse;
    return (data.results ?? []).flatMap((item): Track[] => {
        if (!item.trackId || !item.trackName) {
            return [];
        }
        return [
            {
                key: `spotify:itunes:${item.trackId}`,
                provider: 'spotify',
                id: String(item.trackId),
                title: item.trackName,
                artist: item.artistName?.trim() || 'Apple Music',
                album: item.collectionName,
                durationMs: item.trackTimeMillis ?? 0,
                artworkUrl: item.artworkUrl100?.replace('100x100', '600x600'),
                sourceUrl: item.trackViewUrl,
                quality: 'Apple Music → YouTube Music',
            },
        ];
    });
}

async function search(query: string, limit: number, context: ProviderContext): Promise<Track[]> {
    const failures: string[] = [];

    if (credentials(context)) {
        try {
            return await searchSpotify(query, limit, context);
        } catch (error) {
            failures.push(error instanceof Error ? error.message : String(error));
        }
    }

    try {
        const tracks = await searchDeezer(query, limit);
        if (tracks.length > 0) {
            return tracks;
        }
        failures.push('Deezer ничего не нашёл');
    } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
    }

    try {
        const tracks = await searchItunes(query, limit);
        if (tracks.length > 0) {
            return tracks;
        }
        failures.push('Apple Music ничего не нашёл');
    } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
    }

    throw new Error(`Spotify недоступен (${failures.join('; ')})`);
}

async function resolve(track: Track, _context: ProviderContext): Promise<ResolvedStream> {
    // Spotify отдаёт только метаданные и DRM-потоки: для полного трека
    // находим эту же песню в YouTube Music и играем её оттуда.
    if (!(await detectYtDlp())) {
        throw new Error('Для звука Spotify нужен yt-dlp: выполните yarn tools');
    }
    return resolveByQueryStream(track.artist, track.title, track.durationMs);
}

export const spotifyProvider: MusicProvider = {
    id: 'spotify',
    search,
    resolve,
};
