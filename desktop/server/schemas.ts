import { z } from 'zod';

export const providerSchema = z.enum([
    'youtube',
    'soundcloud',
    'spotify',
    'yandex',
]);

export const usernameSchema = z
    .string()
    .trim()
    .min(3, 'Логин должен быть не короче 3 символов')
    .max(32, 'Логин должен быть не длиннее 32 символов')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'В логине допустимы латиница, цифры, точка, дефис и подчёркивание');

export const registerSchema = z.object({
    username: usernameSchema,
    password: z.string().min(8, 'Пароль должен быть не короче 8 символов').max(200),
    displayName: z.string().trim().max(40).optional(),
});

export const loginSchema = z.object({
    username: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(200),
});

export const settingsSchema = z.object({
    theme: z.enum(['graphite', 'day', 'paper', 'auto', 'custom']),
    customColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    appearance: z.enum(['normal', 'liquid', 'translucent', 'blur']),
    crossfadeEnabled: z.boolean(),
    crossfadeSec: z.number().min(0).max(20),
    eqEnabled: z.boolean(),
    eqPreset: z.string().max(40),
    eqBands: z.array(z.number().min(-12).max(12)).length(10),
    quality: z.enum(['best', 'high', 'normal']),
    playbackRate: z.number().min(0.25).max(2),
    spatialDimension: z.number().int().min(0).max(16),
    spatialIntensity: z.number().min(0).max(1),
    spatialSpeed: z.number().min(0).max(2),
    spatialReverb: z.enum(['off', 'headphones', 'room', 'hall']),
});

export const credentialsSchema = z.object({
    soundcloudClientId: z.string().trim().max(200).optional(),
    yandexToken: z.string().trim().max(4000).optional(),
    spotifyClientId: z.string().trim().max(200).optional(),
    spotifyClientSecret: z.string().trim().max(200).optional(),
});

export const trackSchema = z.object({
    key: z.string().max(300),
    provider: providerSchema,
    id: z.string().min(1).max(200),
    title: z.string().min(1).max(300),
    artist: z.string().min(1).max(300),
    album: z.string().max(300).optional(),
    durationMs: z.number().min(0).max(24 * 60 * 60 * 1000),
    artworkUrl: z.string().url().max(3000).optional(),
    sourceUrl: z.string().url().max(3000).optional(),
    quality: z.string().max(100).optional(),
    preview: z.boolean().optional(),
});

export const searchQuerySchema = z.object({
    q: z.string().trim().min(2, 'Запрос слишком короткий').max(200),
    providers: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const playSchema = z.object({
    track: trackSchema,
});

export const recommendationsQuerySchema = z.object({
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
    limit: z.coerce.number().int().min(1).max(30).default(24),
    refresh: z.coerce.number().int().min(0).max(1).default(0),
    type: z.enum(['library', 'album', 'popular']).default('library'),
    album: z.string().trim().min(1).max(300).optional(),
    artist: z.string().trim().min(1).max(300).optional(),
}).refine((query) => query.type !== 'album' || Boolean(query.album && query.artist), {
    message: 'Выберите альбом',
});

export const historySchema = z.object({
    track: trackSchema,
});
