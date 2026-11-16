import type { Track } from '../../shared/types';
import { fetchWithTimeout } from './http';
import type { MusicProvider, ProviderContext, ResolvedStream } from './types';

const API_URL = 'https://api.vk.com/method/';
// 5.131 — последняя версия, где старые аудио-методы ещё работают
// с пользовательским токеном и правом audio.
const API_VERSION = '5.131';

interface VkThumb {
    photo_600?: string;
    photo_300?: string;
    photo_270?: string;
}

interface VkAlbum {
    title?: string;
    thumb?: VkThumb;
}

interface VkAudio {
    id?: number;
    owner_id?: number;
    artist?: string;
    title?: string;
    duration?: number;
    url?: string;
    access_key?: string;
    album?: VkAlbum;
    is_hq?: number;
}

interface VkErrorPayload {
    error?: {
        error_code?: number;
        error_msg?: string;
    };
}

interface VkListResponse extends VkErrorPayload {
    response?: { count?: number; items?: VkAudio[] } | VkAudio[];
}

function tokenOf(context: ProviderContext): string {
    if (!context.vkToken) {
        throw new Error('VK не настроен: укажите токен VK в настройках');
    }
    return context.vkToken;
}

function errorMessage(payload: VkErrorPayload): string {
    const code = payload.error?.error_code;
    if (code === 5) return 'токен VK недействителен или истёк';
    if (code === 6) return 'VK временно ограничил запросы, попробуйте позже';
    if (code === 15) return 'VK не разрешил доступ к аудио — токену нужно право audio';
    if (code === 100) return 'VK отклонил параметры запроса';
    return payload.error?.error_msg ?? 'VK вернул неизвестную ошибку';
}

async function vkRequest<T extends VkErrorPayload>(
    method: string,
    params: Record<string, string | number>,
    context: ProviderContext,
): Promise<T> {
    const url = new URL(method, API_URL);
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, String(value));
    }
    url.searchParams.set('access_token', tokenOf(context));
    url.searchParams.set('v', API_VERSION);

    const response = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 15000);
    if (!response.ok) {
        throw new Error(`VK ответил HTTP ${response.status}`);
    }
    const data = (await response.json()) as T;
    if (data.error) {
        throw new Error(errorMessage(data));
    }
    return data;
}

function normalizeArtwork(url: string | undefined): string | undefined {
    if (!url) {
        return undefined;
    }
    return url.startsWith('//') ? `https:${url}` : url;
}

function normalizeTrack(item: VkAudio): Track | null {
    if (typeof item.id !== 'number' || typeof item.owner_id !== 'number') {
        return null;
    }
    const title = item.title?.trim();
    if (!title) {
        return null;
    }
    const accessKey = item.access_key?.trim();
    const id = accessKey
        ? `${item.owner_id}_${item.id}_${accessKey}`
        : `${item.owner_id}_${item.id}`;
    const thumb = item.album?.thumb;
    return {
        key: `vk:${id}`,
        provider: 'vk',
        id,
        title,
        artist: item.artist?.trim() || 'VK Музыка',
        album: item.album?.title?.trim(),
        durationMs: Math.max(0, Math.round((item.duration ?? 0) * 1000)),
        artworkUrl: normalizeArtwork(
            thumb?.photo_600 ?? thumb?.photo_300 ?? thumb?.photo_270,
        ),
        sourceUrl: `https://vk.com/audio${item.owner_id}_${item.id}`,
        quality: item.is_hq ? 'MP3 320 кбит/с' : 'MP3 128 кбит/с',
    };
}

async function search(query: string, limit: number, context: ProviderContext): Promise<Track[]> {
    const data = await vkRequest<VkListResponse>(
        'audio.search',
        {
            q: query,
            count: Math.max(1, Math.min(limit, 50)),
            offset: 0,
            sort: 0,
            autocomplete: 1,
        },
        context,
    );
    const items = Array.isArray(data.response) ? data.response : (data.response?.items ?? []);
    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const item of items) {
        const track = normalizeTrack(item);
        if (!track || seen.has(track.key)) {
            continue;
        }
        seen.add(track.key);
        tracks.push(track);
    }
    return tracks;
}

function parseTrackId(value: string): { ownerId: string; audioId: string; accessKey?: string } {
    const [ownerId, audioId, accessKey] = value.split('_');
    if (!ownerId || !audioId) {
        throw new Error('Некорректный идентификатор трека VK');
    }
    return { ownerId, audioId, accessKey };
}

async function fetchById(
    method: string,
    params: Record<string, string | number>,
    context: ProviderContext,
): Promise<VkAudio | null> {
    const data = await vkRequest<VkListResponse>(method, params, context);
    const items = Array.isArray(data.response) ? data.response : (data.response?.items ?? []);
    return items.find((item) => Boolean(item.url)) ?? null;
}

async function resolve(track: Track, context: ProviderContext): Promise<ResolvedStream> {
    const { ownerId, audioId, accessKey } = parseTrackId(track.id);
    const audios = accessKey ? `${ownerId}_${audioId}_${accessKey}` : `${ownerId}_${audioId}`;

    let item: VkAudio | null = null;
    let lastError: unknown = null;
    try {
        item = await fetchById('audio.getById', { audios }, context);
    } catch (error) {
        lastError = error;
    }
    if (!item) {
        // Старые токены иногда не знают audio.getById — пробуем audio.get.
        try {
            item = await fetchById(
                'audio.get',
                { owner_id: ownerId, audio_ids: audioId },
                context,
            );
        } catch (error) {
            lastError = error;
        }
    }
    if (!item?.url) {
        const reason = lastError instanceof Error ? ` (${lastError.message})` : '';
        throw new Error(`VK не отдал ссылку на аудио${reason}`);
    }

    const quality = item.is_hq ? 'MP3 320 кбит/с' : 'MP3 128 кбит/с';
    // Новые токены VK всё чаще отдают HLS вместо прямого MP3.
    if (/\.m3u8(?:[?#]|$)/i.test(item.url)) {
        return {
            kind: 'hls',
            url: item.url,
            mimeType: 'application/vnd.apple.mpegurl',
            quality,
        };
    }
    return {
        kind: 'file',
        url: item.url,
        mimeType: 'audio/mpeg',
        quality,
    };
}

export const vkProvider: MusicProvider = {
    id: 'vk',
    search,
    resolve,
};
