import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ProviderId, RecommendationsResponse, Track } from '../../shared/types';
import { PROVIDER_IDS } from '../../shared/types';
import type { HistoryRow, LibraryRow } from '../db';
import type { ProviderContext } from '../providers/types';
import { detectYtDlp, resolveStream, searchAll, topTracks } from '../providers';
import { playSchema, recommendationsQuerySchema, searchQuerySchema } from '../schemas';
import { createProxyToken, createStreamToken } from '../stream-token';
import { parseTrackRows } from '../track-utils';
import { buildProviderContext, getCredentials, getSettings } from '../user-data';

function contextFor(request: FastifyRequest) {
    const settings = getSettings(request.database, request.user.id);
    const credentials = getCredentials(request.database, request.secretBox, request.user.id);
    return buildProviderContext(settings, credentials);
}

// Первый трек после поиска готовим заранее: пока пользователь выбирает,
// yt-dlp уже достаёт ссылку, и нажатие играет почти сразу.
let lastPrefetchAt = 0;
function prefetchTopTrack(tracks: Track[], context: ProviderContext): void {
    if (Date.now() - lastPrefetchAt < 4000) {
        return;
    }
    const top = tracks.find((track) => track.provider === 'youtube') ?? tracks[0];
    if (!top) {
        return;
    }
    lastPrefetchAt = Date.now();
    void resolveStream(top, context).catch(() => undefined);
}

function normalizeSignature(value: string): string {
    return value
        .toLowerCase()
        .normalize('NFKD')
        .replace(/\p{Diacritic}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

// Некоторые источники пишут исполнителя в названии трека:
// «Locked23 & семьсот семь - Сон» и «Сон» должны считаться одним треком.
function trackSignature(title: string, artist: string): string {
    const artistKey = normalizeSignature(artist);
    let titleKey = normalizeSignature(title);
    if (artistKey && titleKey.includes(artistKey)) {
        titleKey = titleKey.replace(artistKey, ' ').replace(/\s+/g, ' ').trim();
    }
    return `${titleKey} ${artistKey}`.trim();
}

// Поиск YouTube по имени артиста возвращает не только музыку: рекламу,
// подкасты, lyric- и slowed-перезаливы. Для рекомендаций такие треки лишние.
const NON_MUSIC_WORDS = new Set([
    'album',
    'playlist',
    'compilation',
    'podcast',
    'interview',
    'review',
    'reaction',
    'unboxing',
    'tutorial',
    'preview',
    'lyrics',
    'instrumental',
    'karaoke',
    'slowed',
    'sped',
    'mix',
    'альбом',
    'плейлист',
    'сборник',
    'подкаст',
    'интервью',
    'обзор',
    'реакция',
    'караоке',
]);

const NON_MUSIC_PHRASES = [
    'type beat',
    'speed up',
    'sped up',
    'текст песни',
    'beta launch',
    'product description',
    'ai memory',
    'ai intelligence',
    'getting started',
    'vector db',
    'vector database',
    'how to use',
    'туториал',
];

function looksLikeMusic(track: Track): boolean {
    const title = normalizeSignature(track.title);
    if (!title) return false;
    if (title.split(' ').some((word) => NON_MUSIC_WORDS.has(word))) return false;
    return !NON_MUSIC_PHRASES.some((phrase) => title.includes(phrase));
}

function matchesArtist(track: Track, normalizedArtists: string[]): boolean {
    const value = normalizeSignature(track.artist);
    if (!value) return false;
    return normalizedArtists.some((artist) => value === artist || value.includes(artist));
}

function hasPlausibleDuration(track: Track): boolean {
    if (track.provider !== 'youtube') return true;
    return track.durationMs >= 45_000 && track.durationMs <= 15 * 60_000;
}

interface RecommendationFeed {
    tracks: Track[];
    reason: string;
    seenKeys: Set<string>;
    seenSignatures: Set<string>;
    artists: string[];
    knownArtists: Set<string>;
    artistCursor: number;
    terms: string[];
    termCursor: number;
    popularLoaded: boolean;
    exhausted: boolean;
    updatedAt: number;
}

const FEED_TTL_MS = 30 * 60 * 1000;
const FEED_MAX_TRACKS = 240;
// Когда любимые артисты закончились, лента расширяется общими запросами.
const GENERIC_FEED_TERMS = [
    'indie',
    'electronic',
    'chill',
    'hip hop',
    'rock classics',
    'jazz',
    'lo-fi',
    'r&b',
    'synthwave',
    'acoustic',
    'поп',
    'русский рок',
    'диско',
    'фанк',
    'soul',
];

const recommendationFeeds = new Map<string, RecommendationFeed>();

function pruneRecommendationFeeds(): void {
    const now = Date.now();
    for (const [userId, feed] of recommendationFeeds) {
        if (now - feed.updatedAt > FEED_TTL_MS) {
            recommendationFeeds.delete(userId);
        }
    }
}

function rememberArtist(feed: RecommendationFeed, artist: string): void {
    const normalized = normalizeSignature(artist);
    if (
        !normalized ||
        feed.knownArtists.has(normalized) ||
        feed.artists.length >= 200
    ) {
        return;
    }
    feed.knownArtists.add(normalized);
    feed.artists.push(artist);
}

function appendRecommendation(
    feed: RecommendationFeed,
    track: Track,
    artistFilter?: string,
): boolean {
    if (feed.tracks.length >= FEED_MAX_TRACKS || track.preview) {
        return false;
    }
    if (!looksLikeMusic(track) || !hasPlausibleDuration(track)) {
        return false;
    }
    if (artistFilter && !matchesArtist(track, [artistFilter])) {
        return false;
    }
    const signature = trackSignature(track.title, track.artist);
    if (!signature || feed.seenKeys.has(track.key) || feed.seenSignatures.has(signature)) {
        return false;
    }
    feed.seenKeys.add(track.key);
    feed.seenSignatures.add(signature);
    feed.tracks.push(track);
    rememberArtist(feed, track.artist);
    return true;
}

function createRecommendationFeed(
    library: Track[],
    history: Track[],
    topArtists: string[],
): RecommendationFeed {
    const seenKeys = new Set([...library, ...history].map((track) => track.key));
    const seenSignatures = new Set(
        [...library, ...history].map((track) => trackSignature(track.title, track.artist)),
    );
    const feed: RecommendationFeed = {
        tracks: [],
        reason:
            topArtists.length > 0
                ? `Похоже на ${topArtists.join(' и ')}`
                : 'Популярное и свежее',
        seenKeys,
        seenSignatures,
        artists: [],
        knownArtists: new Set(),
        artistCursor: 0,
        terms: [...GENERIC_FEED_TERMS],
        termCursor: 0,
        popularLoaded: false,
        exhausted: false,
        updatedAt: Date.now(),
    };
    for (const artist of topArtists) {
        rememberArtist(feed, artist);
    }
    return feed;
}

async function availableFeedProviders(): Promise<ProviderId[]> {
    const available: ProviderId[] = ['soundcloud', 'yandex'];
    if (await detectYtDlp()) {
        available.push('youtube');
    }
    // Spotify доступен всегда: без ключей поиск идёт по каталогу Deezer.
    available.push('spotify');
    return available;
}

async function seedRecommendationFeed(
    feed: RecommendationFeed,
    context: ProviderContext,
    topArtists: string[],
): Promise<void> {
    const available = await availableFeedProviders();
    if (topArtists.length === 0) {
        feed.popularLoaded = true;
        const popular = await topTracks(40, context);
        for (const track of popular) {
            appendRecommendation(feed, track);
        }
        return;
    }
    const results = await Promise.allSettled(
        topArtists.map((artist) => searchAll(artist, available, 10, context)),
    );
    results.forEach((result, index) => {
        const artist = topArtists[index];
        if (!artist || result.status !== 'fulfilled') {
            return;
        }
        const normalized = normalizeSignature(artist);
        for (const track of result.value.tracks) {
            appendRecommendation(feed, track, normalized);
        }
    });
    if (feed.tracks.length < 8) {
        feed.popularLoaded = true;
        const popular = await topTracks(40, context);
        for (const track of popular) {
            appendRecommendation(feed, track);
        }
    }
}

async function extendRecommendationFeed(
    feed: RecommendationFeed,
    context: ProviderContext,
    want: number,
): Promise<void> {
    if (feed.tracks.length >= want || feed.exhausted) {
        return;
    }
    const available = await availableFeedProviders();
    let steps = 0;
    while (feed.tracks.length < want && !feed.exhausted && steps < 6) {
        steps += 1;
        if (feed.artistCursor < feed.artists.length) {
            const batch: Array<{ artist: string; normalized: string }> = [];
            while (feed.artistCursor < feed.artists.length && batch.length < 2) {
                const artist = feed.artists[feed.artistCursor];
                feed.artistCursor += 1;
                if (!artist) {
                    continue;
                }
                const normalized = normalizeSignature(artist);
                if (normalized) {
                    batch.push({ artist, normalized });
                }
            }
            if (batch.length === 0) {
                continue;
            }
            const results = await Promise.allSettled(
                batch.map(({ artist }) => searchAll(artist, available, 8, context)),
            );
            results.forEach((result, index) => {
                const entry = batch[index];
                if (!entry || result.status !== 'fulfilled') {
                    return;
                }
                for (const track of result.value.tracks) {
                    appendRecommendation(feed, track, entry.normalized);
                }
            });
            continue;
        }
        if (feed.termCursor < feed.terms.length) {
            const term = feed.terms[feed.termCursor];
            feed.termCursor += 1;
            if (!term) {
                continue;
            }
            const result = await searchAll(term, available, 8, context);
            const termKey = normalizeSignature(term);
            for (const track of result.tracks) {
                // Поиск «indie» возвращает десятки треков с названием «Indie»:
                // это не музыка по вкусу, а совпадение с жанровым словом.
                if (normalizeSignature(track.title) === termKey) {
                    continue;
                }
                appendRecommendation(feed, track);
            }
            continue;
        }
        if (!feed.popularLoaded) {
            feed.popularLoaded = true;
            const popular = await topTracks(40, context);
            for (const track of popular) {
                appendRecommendation(feed, track);
            }
            continue;
        }
        feed.exhausted = true;
    }
}

export async function musicRoutes(app: FastifyInstance): Promise<void> {
    app.get('/search', async (request, reply) => {
        const parsed = searchQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Неверный запрос' });
        }
        const requestedRaw = parsed.data.providers
            ? parsed.data.providers.split(',')
            : PROVIDER_IDS;
        const requested = requestedRaw.filter(
            (id): id is ProviderId => (PROVIDER_IDS as string[]).includes(id),
        );
        if (requested.length === 0) {
            return reply.code(400).send({ error: 'Не выбран ни один источник' });
        }
        try {
            const context = contextFor(request);
            const result = await searchAll(
                parsed.data.q,
                requested,
                parsed.data.limit,
                context,
            );
            prefetchTopTrack(result.tracks, context);
            return reply.send(result);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return reply.code(502).send({ error: message });
        }
    });

    app.post('/play', async (request, reply) => {
        const parsed = playSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: 'Некорректные данные трека' });
        }
        const track = parsed.data.track;
        try {
            const resolved = await resolveStream(track, contextFor(request));
            if (resolved.kind === 'hls') {
                // HLS идёт через Lumen: CDN-плейлисты и сегменты могут не отдавать
                // CORS-заголовки для renderer, а прокси заодно скрывает подписанные ссылки.
                const token = createProxyToken(request.user.id, resolved.url);
                return reply.send({
                    source: {
                        kind: 'hls',
                        url: `/api/hls?t=${encodeURIComponent(token)}`,
                        mimeType: resolved.mimeType ?? 'application/vnd.apple.mpegurl',
                        quality: resolved.quality,
                        expiresAt: Date.now() + 30 * 60 * 1000,
                    },
                });
            }
            const token = createStreamToken(request.user.id, track);
            return reply.send({
                source: {
                    kind: 'file',
                    url: `/api/audio?t=${encodeURIComponent(token)}`,
                    mimeType: resolved.mimeType,
                    quality: resolved.quality,
                    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
                },
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return reply.code(502).send({ error: message });
        }
    });

    app.get('/recommendations', async (request, reply) => {
        const parsed = recommendationsQuerySchema.safeParse(request.query);
        if (!parsed.success) {
            return reply.code(400).send({
                error: parsed.error.issues[0]?.message ?? 'Неверный запрос',
            });
        }
        const { offset, limit, refresh, type, album, artist } = parsed.data;
        const feedKey = JSON.stringify([request.user.id, type, album ?? '', artist ?? '']);
        pruneRecommendationFeeds();

        const context = contextFor(request);
        const libraryRows = request.database.all<LibraryRow>(
            'SELECT * FROM library WHERE user_id = ? ORDER BY added_at DESC LIMIT 100',
            request.user.id,
        );
        const historyRows = request.database.all<HistoryRow>(
            'SELECT * FROM history WHERE user_id = ? ORDER BY played_at DESC LIMIT 120',
            request.user.id,
        );
        const library = parseTrackRows(libraryRows);
        const history = parseTrackRows(historyRows);

        const artistScores = new Map<string, number>();
        for (const track of library) {
            artistScores.set(track.artist, (artistScores.get(track.artist) ?? 0) + 3);
        }
        const topArtists = [...artistScores.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([artist]) => artist);

        if (type === 'album' && !library.some((track) => track.album === album && track.artist === artist)) {
            return reply.code(400).send({ error: 'Альбом не найден в библиотеке' });
        }
        let feed = refresh === 1 ? undefined : recommendationFeeds.get(feedKey);
        if (!feed) {
            const seeds = type === 'album' ? [artist!] : type === 'popular' ? [] : topArtists;
            feed = createRecommendationFeed(library, history, seeds);
            if (type === 'album') {
                feed.reason = `По исполнителю альбома «${album}»: ${artist}`;
                feed.terms = [];
                feed.popularLoaded = true;
            } else if (type === 'popular') {
                feed.reason = 'Популярные треки';
                feed.terms = [];
            }
            recommendationFeeds.set(feedKey, feed);
            try {
                if (type === 'library' && seeds.length === 0) {
                    feed.reason = 'Добавьте музыку в библиотеку';
                    feed.exhausted = true;
                } else if (type === 'album') {
                    const available = await availableFeedProviders();
                    const result = await searchAll(artist!, available, 10, context);
                    for (const track of result.tracks) appendRecommendation(feed, track, normalizeSignature(artist!));
                } else {
                    await seedRecommendationFeed(feed, context, seeds);
                }
                if (type === 'popular' || type === 'album') feed.exhausted = true;
            } catch (error) {
                recommendationFeeds.delete(feedKey);
                const message = error instanceof Error ? error.message : String(error);
                return reply.code(502).send({ error: message });
            }
        }
        feed.updatedAt = Date.now();
        try {
            await extendRecommendationFeed(
                feed,
                context,
                Math.min(offset + limit, FEED_MAX_TRACKS),
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return reply.code(502).send({ error: message });
        }

        const tracks = feed.tracks.slice(offset, offset + limit);
        const hasMore =
            offset + tracks.length < feed.tracks.length ||
            (!feed.exhausted && feed.tracks.length < FEED_MAX_TRACKS && tracks.length > 0);
        return reply.send({
            tracks,
            reason: feed.reason,
            hasMore,
            nextOffset: offset + tracks.length,
        } satisfies RecommendationsResponse);
    });
}
