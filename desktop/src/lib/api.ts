import type {
    CredentialsStatus,
    PlaybackSource,
    Playlist,
    ProviderId,
    RecommendationsResponse,
    SearchResponse,
    ServicesStatus,
    Settings,
    Track,
    User,
} from '../../shared/types';

export class ApiError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

const DEFAULT_TIMEOUT_MS = 20_000;

interface RequestOptions {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    // При смене сети Chromium обрывает запросы без ответа, а зависший fetch
    // держит сокет до перезапуска окна — поэтому ограничиваем ожидание.
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const external = options.signal;
    const forwardAbort = (): void => controller.abort();
    if (external) {
        if (external.aborted) {
            controller.abort();
        } else {
            external.addEventListener('abort', forwardAbort, { once: true });
        }
    }

    try {
        const response = await fetch(path, {
            method: options.method ?? 'GET',
            headers,
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            credentials: 'same-origin',
            signal: controller.signal,
        });
        if (!response.ok) {
            let message = `Ошибка ${response.status}`;
            try {
                const payload = (await response.json()) as { error?: string };
                if (payload.error) {
                    message = payload.error;
                }
            } catch {
                // тело ответа может быть пустым
            }
            throw new ApiError(message, response.status);
        }
        return (await response.json()) as T;
    } catch (error) {
        if (timedOut) {
            throw new Error('Локальный сервер не ответил вовремя');
        }
        if (!controller.signal.aborted && error instanceof TypeError) {
            throw new Error('Нет связи с локальным сервером — попробуйте ещё раз');
        }
        throw error;
    } finally {
        window.clearTimeout(timeout);
        external?.removeEventListener('abort', forwardAbort);
    }
}

export const api = {
    me: (signal?: AbortSignal): Promise<{ user: User }> =>
        request('/api/auth/me', { signal }),

    login: (username: string, password: string): Promise<{ user: User }> =>
        request('/api/auth/login', { method: 'POST', body: { username, password } }),

    register: (
        username: string,
        password: string,
        displayName?: string,
    ): Promise<{ user: User }> =>
        request('/api/auth/register', {
            method: 'POST',
            body: { username, password, displayName: displayName?.trim() || undefined },
        }),

    logout: (): Promise<{ ok: boolean }> => request('/api/auth/logout', { method: 'POST' }),

    settings: (): Promise<{ settings: Settings }> => request('/api/settings'),

    saveSettings: (settings: Partial<Settings>): Promise<{ settings: Settings }> =>
        request('/api/settings', { method: 'PUT', body: settings }),

    services: (): Promise<{ status: ServicesStatus }> => request('/api/services'),

    credentials: (): Promise<{ status: CredentialsStatus }> => request('/api/credentials'),

    saveCredentials: (
        data: Partial<{
            soundcloudClientId: string;
            yandexToken: string;
            spotifyClientId: string;
            spotifyClientSecret: string;
        }>,
    ): Promise<{ status: CredentialsStatus }> =>
        request('/api/credentials', { method: 'PUT', body: data }),

    updateAccount: (displayName: string): Promise<{ user: User }> =>
        request('/api/account', { method: 'PATCH', body: { displayName } }),

    search: (
        query: string,
        providers: ProviderId[],
        limit = 8,
        signal?: AbortSignal,
    ): Promise<SearchResponse> => {
        const params = new URLSearchParams({
            q: query,
            providers: providers.join(','),
            limit: String(limit),
        });
        return request(`/api/search?${params.toString()}`, { signal, timeoutMs: 90_000 });
    },

    play: (track: Track): Promise<{ source: PlaybackSource }> =>
        request('/api/play', { method: 'POST', body: { track }, timeoutMs: 120_000 }),

    library: (): Promise<{ tracks: Track[] }> => request('/api/library'),

    like: (track: Track): Promise<{ track: Track }> =>
        request('/api/library', { method: 'POST', body: { track } }),

    unlike: (key: string): Promise<{ ok: boolean }> =>
        request(`/api/library/${encodeURIComponent(key)}`, { method: 'DELETE' }),

    reorderLibrary: (keys: string[]): Promise<{ ok: boolean }> =>
        request('/api/library/order', { method: 'PUT', body: { keys } }),

    playlists: (): Promise<{ playlists: Playlist[] }> => request('/api/playlists'),
    createPlaylist: (name: string): Promise<{ playlist: Playlist }> => request('/api/playlists', { method: 'POST', body: { name } }),
    deletePlaylist: (id: string): Promise<{ ok: boolean }> => request(`/api/playlists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    addPlaylistTrack: (id: string, track: Track): Promise<{ track: Track }> => request(`/api/playlists/${encodeURIComponent(id)}/tracks`, { method: 'POST', body: { track } }),
    removePlaylistTrack: (id: string, key: string): Promise<{ ok: boolean }> => request(`/api/playlists/${encodeURIComponent(id)}/tracks/${encodeURIComponent(key)}`, { method: 'DELETE' }),

    history: (limit = 30): Promise<{ tracks: Track[] }> =>
        request(`/api/history?limit=${limit}`),

    recordHistory: (track: Track): Promise<{ ok: boolean }> =>
        request('/api/history', { method: 'POST', body: { track } }),

    recommendations: (
        offset = 0,
        limit = 24,
        refresh = false,
        type: 'library' | 'album' | 'popular' = 'library',
        album?: string,
        artist?: string,
    ): Promise<RecommendationsResponse> => {
        const params = new URLSearchParams({
            offset: String(offset),
            limit: String(limit),
        });
        params.set('type', type);
        if (album) params.set('album', album);
        if (artist) params.set('artist', artist);
        if (refresh) {
            params.set('refresh', '1');
        }
        return request(`/api/recommendations?${params.toString()}`, {
            timeoutMs: 120_000,
        });
    },
};

export function imageUrl(url: string | undefined | null): string | undefined {
    if (!url) {
        return undefined;
    }
    const normalized = url.startsWith('http://') ? `https://${url.slice(7)}` : url;
    if (!normalized.startsWith('https://')) {
        return undefined;
    }
    return `/api/image?u=${encodeURIComponent(normalized)}`;
}

export function absoluteImageUrl(url: string | undefined | null): string | undefined {
    const relative = imageUrl(url);
    if (!relative) {
        return undefined;
    }
    return new URL(relative, window.location.origin).toString();
}
