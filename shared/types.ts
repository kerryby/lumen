export type ProviderId = 'youtube' | 'soundcloud' | 'spotify' | 'vk' | 'yandex';

export const PROVIDER_IDS: ProviderId[] = [
    'youtube',
    'soundcloud',
    'spotify',
    'vk',
    'yandex',
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
    youtube: 'YouTube Music',
    soundcloud: 'SoundCloud',
    spotify: 'Spotify',
    vk: 'VK Музыка',
    yandex: 'Яндекс.Музыка',
};

export interface Track {
    key: string;
    provider: ProviderId;
    id: string;
    title: string;
    artist: string;
    album?: string;
    durationMs: number;
    artworkUrl?: string;
    sourceUrl?: string;
    quality?: string;
    preview?: boolean;
}

export interface User {
    id: string;
    username: string;
    displayName: string;
    createdAt: number;
}

export type ThemeId = 'graphite' | 'day' | 'paper' | 'auto';

export const THEME_IDS: ThemeId[] = ['graphite', 'day', 'paper', 'auto'];

export type AudioQuality = 'best' | 'high' | 'normal';
export type SpatialReverb = 'off' | 'headphones' | 'room' | 'hall';

export interface Settings {
    theme: ThemeId;
    crossfadeEnabled: boolean;
    crossfadeSec: number;
    eqEnabled: boolean;
    eqPreset: string;
    eqBands: number[];
    quality: AudioQuality;
    playbackRate: number;
    spatialDimension: number;
    spatialIntensity: number;
    spatialSpeed: number;
    spatialReverb: SpatialReverb;
}

export interface SpatialSettings {
    dimension: number;
    intensity: number;
    speed: number;
    reverb: SpatialReverb;
}

export interface ServicesStatus {
    youtube: { configured: boolean; version?: string; detail?: string };
    soundcloud: { configured: boolean; mode: 'auto' | 'manual'; detail?: string };
    spotify: { configured: boolean; detail?: string };
    vk: { configured: boolean; detail?: string };
    yandex: { configured: boolean; mode: 'full' | 'youtube'; detail?: string };
}

export interface CredentialsStatus {
    soundcloudClientId: boolean;
    yandexToken: boolean;
    vkToken: boolean;
    spotifyClientId: boolean;
    spotifyClientSecret: boolean;
    spotifyClientIdPreview?: string;
}

export interface SearchResponse {
    tracks: Track[];
    errors: Partial<Record<ProviderId, string>>;
    tookMs: number;
}

export interface PlaybackSource {
    kind: 'file' | 'hls';
    url: string;
    mimeType?: string;
    quality?: string;
    expiresAt?: number;
}

export interface RecommendationsResponse {
    tracks: Track[];
    reason: string;
    hasMore: boolean;
    nextOffset: number;
}

export interface ApiError {
    error: string;
}
