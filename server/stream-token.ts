import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ProviderId } from '../shared/types';

const secret = randomBytes(32);
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

export interface ProxyTokenPayload {
    u: string;
    url: string;
    exp: number;
}

export interface StreamTokenPayload {
    u: string;
    p: ProviderId;
    id: string;
    title: string;
    artist: string;
    durationMs: number;
    exp: number;
}

function sign(payload: string): string {
    return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createStreamToken(
    userId: string,
    track: { provider: ProviderId; id: string; title: string; artist: string; durationMs: number },
): string {
    const payload: StreamTokenPayload = {
        u: userId,
        p: track.provider,
        id: track.id,
        title: track.title,
        artist: track.artist,
        durationMs: track.durationMs,
        exp: Date.now() + TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return `${encoded}.${sign(encoded)}`;
}

function decodeSigned<T>(token: string, maxLength: number): T | null {
    if (!token || token.length > maxLength) {
        return null;
    }
    const dot = token.lastIndexOf('.');
    if (dot <= 0) {
        return null;
    }
    const encoded = token.slice(0, dot);
    const signature = token.slice(dot + 1);
    const expected = sign(encoded);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
        actualBuffer.length !== expectedBuffer.length ||
        !timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
        return null;
    }
    try {
        return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    } catch {
        return null;
    }
}

export function verifyStreamToken(token: string): StreamTokenPayload | null {
    const payload = decodeSigned<StreamTokenPayload>(token, 4096);
    if (!payload || !payload.u || !payload.p || !payload.id || payload.exp <= Date.now()) {
        return null;
    }
    return payload;
}

// Ссылки HLS-сегментов приходят с подписью CDN и могут быть очень длинными,
// поэтому для проксируемых URL используется отдельный лимит длины токена.
export function createProxyToken(userId: string, url: string): string {
    const payload: ProxyTokenPayload = {
        u: userId,
        url,
        exp: Date.now() + TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return `${encoded}.${sign(encoded)}`;
}

export function verifyProxyToken(token: string): ProxyTokenPayload | null {
    const payload = decodeSigned<ProxyTokenPayload>(token, 16384);
    if (!payload || !payload.u || !payload.url || payload.exp <= Date.now()) {
        return null;
    }
    try {
        const url = new URL(payload.url);
        if (url.protocol !== 'https:') {
            return null;
        }
    } catch {
        return null;
    }
    return payload;
}
