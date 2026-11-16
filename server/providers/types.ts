import type { AudioQuality, ProviderId, Track } from '../../shared/types';

export interface ProviderContext {
    soundcloudClientId?: string;
    yandexToken?: string;
    vkToken?: string;
    spotifyClientId?: string;
    spotifyClientSecret?: string;
    quality: AudioQuality;
}

export interface ResolvedStream {
    kind: 'file' | 'hls';
    url: string;
    mimeType?: string;
    quality?: string;
    headers?: Record<string, string>;
}

export interface MusicProvider {
    id: ProviderId;
    search(query: string, limit: number, context: ProviderContext): Promise<Track[]>;
    resolve(track: Track, context: ProviderContext): Promise<ResolvedStream>;
}
