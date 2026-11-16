import type { ProviderContext } from './providers/types';
import type { Database, CredentialsRow, SettingsRow } from './db';
import type { SecretBox } from './security';
import { DEFAULT_SETTINGS } from '../shared/defaults';
import { THEME_IDS } from '../shared/types';
import type { Settings } from '../shared/types';
import { settingsSchema } from './schemas';

export interface StoredCredentials {
    soundcloudClientId?: string;
    yandexToken?: string;
    vkToken?: string;
    spotifyClientId?: string;
    spotifyClientSecret?: string;
}

const EMPTY_CREDENTIALS: StoredCredentials = {};

function clean(value: string | undefined): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

export function getSettings(db: Database, userId: string): Settings {
    const row = db.get<SettingsRow>('SELECT * FROM settings WHERE user_id = ?', userId);
    if (!row) {
        return { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] };
    }
    try {
        const raw = JSON.parse(row.data) as Record<string, unknown>;
        // Старые темы (midnight, ocean и т.д.) больше не существуют: не сбрасываем
        // из-за них остальные настройки, а подставляем тему по умолчанию.
        if (!THEME_IDS.includes(raw.theme as (typeof THEME_IDS)[number])) {
            raw.theme = DEFAULT_SETTINGS.theme;
        }
        // Старый режим объёма хранился одной строкой: переносим его
        // в отдельные параметры вращения и реверба Dotify.
        if (raw.spatialDimension === undefined && typeof raw.spatial === 'string') {
            raw.spatialDimension = raw.spatial === '16d' ? 16 : raw.spatial === '8d' || raw.spatial === '5d' ? 8 : 0;
        }
        delete raw.spatial;
        const parsed = settingsSchema.partial().safeParse(raw);
        if (!parsed.success) {
            return { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] };
        }
        return {
            ...DEFAULT_SETTINGS,
            ...parsed.data,
            eqBands: parsed.data.eqBands ?? [...DEFAULT_SETTINGS.eqBands],
        };
    } catch {
        return { ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] };
    }
}

export function saveSettings(db: Database, userId: string, settings: Settings): void {
    db.run(
        `INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        userId,
        JSON.stringify(settings),
        Date.now(),
    );
}

export function getCredentials(
    db: Database,
    box: SecretBox,
    userId: string,
): StoredCredentials {
    const row = db.get<CredentialsRow>('SELECT * FROM credentials WHERE user_id = ?', userId);
    if (!row) {
        return { ...EMPTY_CREDENTIALS };
    }
    try {
        const parsed = box.decrypt<StoredCredentials>(row.data);
        return {
            soundcloudClientId: clean(parsed.soundcloudClientId),
            yandexToken: clean(parsed.yandexToken),
            vkToken: clean(parsed.vkToken),
            spotifyClientId: clean(parsed.spotifyClientId),
            spotifyClientSecret: clean(parsed.spotifyClientSecret),
        };
    } catch (error) {
        console.error('[credentials] не удалось расшифровать данные:', error);
        return { ...EMPTY_CREDENTIALS };
    }
}

export function saveCredentials(
    db: Database,
    box: SecretBox,
    userId: string,
    credentials: StoredCredentials,
): void {
    db.run(
        `INSERT INTO credentials (user_id, data, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        userId,
        box.encrypt(credentials),
        Date.now(),
    );
}

export function buildProviderContext(settings: Settings, credentials: StoredCredentials): ProviderContext {
    return {
        soundcloudClientId: credentials.soundcloudClientId,
        yandexToken: credentials.yandexToken,
        vkToken: credentials.vkToken,
        spotifyClientId: credentials.spotifyClientId,
        spotifyClientSecret: credentials.spotifyClientSecret,
        quality: settings.quality,
    };
}
