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

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function credentials(context: ProviderContext): { clientId: string; clientSecret: string } {
    if (!context.spotifyClientId || !context.spotifyClientSecret) {
        throw new Error('Spotify не настроен: укажите Client ID и Client Secret в настройках');
    }
    return { clientId: context.spotifyClientId, clientSecret: context.spotifyClientSecret };
}

async function getToken(context: ProviderContext, force = false): Promise<string> {
    const { clientId, clientSecret } = credentials(context);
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

async function spotifySearch(
    query: string,
    limit: number,
    context: ProviderContext,
): Promise<SpotifySearchResponse> {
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
        return (await response.json()) as SpotifySearchResponse;
    }
    throw new Error('Spotify недоступен');
}

function pickImage(images: SpotifyImage[] | undefined): string | undefined {
    if (!images || images.length === 0) {
        return undefined;
    }
    const preferred = images.find((image) => (image.width ?? 0) >= 300 && (image.width ?? 0) <= 640);
    return preferred?.url ?? images[0]?.url;
}

async function search(query: string, limit: number, context: ProviderContext): Promise<Track[]> {
    const data = await spotifySearch(query, limit, context);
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
                quality: 'через YouTube Music',
            },
        ];
    });
}

async function resolve(track: Track, _context: ProviderContext): Promise<ResolvedStream> {
    // Spotify отдаёт только метаданные и DRM-потоки: для полного трека
    // находим эту же песню в YouTube Music и играем её оттуда.
    if (!(await detectYtDlp())) {
        throw new Error('Для звука Spotify нужен yt-dlp в системе');
    }
    return resolveByQueryStream(track.artist, track.title, track.durationMs);
}

export const spotifyProvider: MusicProvider = {
    id: 'spotify',
    search,
    resolve,
};
