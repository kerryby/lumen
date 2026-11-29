export type ProviderId = 'youtube' | 'soundcloud' | 'spotify' | 'yandex';

export const PROVIDER_IDS: ProviderId[] = [
    'youtube',
    'soundcloud',
    'spotify',
    'yandex',
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
    youtube: 'YouTube Music',
    soundcloud: 'SoundCloud',
    spotify: 'Spotify',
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

export interface Playlist {
    id: string;
    name: string;
    tracks: Track[];
}

export interface User {
    id: string;
    username: string;
    displayName: string;
    createdAt: number;
}

export type ThemeId = 'graphite' | 'day' | 'paper' | 'auto' | 'custom';
export type AppearanceStyle = 'normal' | 'liquid' | 'translucent' | 'blur';

export const THEME_IDS: ThemeId[] = ['graphite', 'day', 'paper', 'auto', 'custom'];

export type AudioQuality = 'best' | 'high' | 'normal';
export type SpatialReverb = 'off' | 'headphones' | 'room' | 'hall';

export interface Settings {
    theme: ThemeId;
    customColor: string;
    appearance: AppearanceStyle;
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
    spotify: { configured: boolean; mode: 'spotify' | 'fallback'; detail?: string };
    yandex: { configured: boolean; mode: 'full' | 'youtube'; detail?: string };
}

export interface CredentialsStatus {
    soundcloudClientId: boolean;
    yandexToken: boolean;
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

export type RecommendationType = 'library' | 'album' | 'popular';

export interface RecommendationsResponse {
    tracks: Track[];
    reason: string;
    hasMore: boolean;
    nextOffset: number;
}

export interface ApiError {
    error: string;
}
