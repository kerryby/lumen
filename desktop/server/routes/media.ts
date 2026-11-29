import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ProviderId, Track } from '../../shared/types';
import { PROVIDER_IDS } from '../../shared/types';
import type { Database } from '../db';
import { resolveStream } from '../providers';
import type { ResolvedStream } from '../providers/types';
import { USER_AGENT } from '../providers/http';
import type { SecretBox } from '../security';
import { createProxyToken, verifyProxyToken, verifyStreamToken } from '../stream-token';
import { buildProviderContext, getCredentials, getSettings } from '../user-data';
import { fetchThroughTunnel } from '../youtube-tunnel';

const IMAGE_HOSTS = [
    'sndcdn.com',
    'ytimg.com',
    'yandex.net',
    'yandex.ru',
    'scdn.co',
    'spotifycdn.com',
    'googleusercontent.com',
    'ggpht.com',
];

const FORWARD_HEADERS = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'cache-control',
    'etag',
    'last-modified',
];

function isAllowedImageHost(hostname: string): boolean {
    const host = hostname.toLowerCase();
    return IMAGE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function contextForUser(database: Database, secretBox: SecretBox, userId: string) {
    return buildProviderContext(
        getSettings(database, userId),
        getCredentials(database, secretBox, userId),
    );
}

function upstreamHeaders(request: FastifyRequest, resolved: ResolvedStream): Record<string, string> {
    const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        ...resolved.headers,
    };
    if (request.headers.range) {
        const range = request.headers.range;
        if (typeof range === 'string') {
            headers.Range = range;
        }
    }
    if (request.headers['if-range']) {
        const ifRange = request.headers['if-range'];
        if (typeof ifRange === 'string') {
            headers['If-Range'] = ifRange;
        }
    }
    return headers;
}

async function openUpstream(
    request: FastifyRequest,
    track: Track,
    context: ReturnType<typeof contextForUser>,
): Promise<{ response: Response; resolved: ResolvedStream }> {
    let resolved = await resolveStream(track, context);
    if (resolved.kind !== 'file') {
        throw new Error('Источник вернул HLS-поток вместо файла');
    }
    let response = await fetchThroughTunnel(resolved.url, {
        headers: upstreamHeaders(request, resolved),
        redirect: 'follow',
    });
    if ([401, 403, 404, 410, 429, 500, 502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        resolved = await resolveStream(track, context, true);
        if (resolved.kind !== 'file') {
            throw new Error('Источник вернул HLS-поток вместо файла');
        }
        response = await fetchThroughTunnel(resolved.url, {
            headers: upstreamHeaders(request, resolved),
            redirect: 'follow',
        });
    }
    return { response, resolved };
}

function upstreamResponseHeaders(
    upstream: Response,
    fallbackMime: string | undefined,
): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const name of FORWARD_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) {
            headers[name] = value;
        }
    }
    if (!headers['content-type']) {
        headers['content-type'] = fallbackMime ?? 'application/octet-stream';
    }
    return headers;
}

async function pipeUpstream(
    request: FastifyRequest,
    reply: FastifyReply,
    upstream: Response,
    fallbackMime: string | undefined,
    label: string,
): Promise<void> {
    reply.hijack();
    reply.raw.writeHead(upstream.status, upstreamResponseHeaders(upstream, fallbackMime));
    if (request.method === 'HEAD' || !upstream.body) {
        await upstream.body?.cancel().catch(() => undefined);
        reply.raw.end();
        return;
    }

    const reader = upstream.body.getReader();
    let finished = false;
    const abort = (): void => {
        if (!finished) {
            finished = true;
            void reader.cancel().catch(() => undefined);
        }
    };
    // Ждём drain или закрытие сокета: после отмены запроса drain уже не придёт.
    const waitForDrain = (): Promise<void> =>
        new Promise<void>((resolve) => {
            if (reply.raw.destroyed) {
                resolve();
                return;
            }
            const settle = (): void => {
                reply.raw.off('drain', settle);
                reply.raw.off('close', settle);
                resolve();
            };
            reply.raw.once('drain', settle);
            reply.raw.once('close', settle);
        });
    reply.raw.on('close', abort);
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (reply.raw.destroyed) {
                abort();
                break;
            }
            if (!reply.raw.write(value)) {
                await waitForDrain();
            }
        }
        finished = true;
        reply.raw.end();
    } catch (error) {
        finished = true;
        request.log.warn(
            { stream: label },
            `поток прервался: ${error instanceof Error ? error.message : String(error)}`,
        );
        reply.raw.destroy();
    } finally {
        reply.raw.off('close', abort);
    }
}

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
    app.route({
        method: ['GET', 'HEAD'],
        url: '/audio',
        handler: async (request, reply) => {
            const token = (request.query as { t?: string }).t;
            const payload = token ? verifyStreamToken(token) : null;
            if (!payload) {
                return reply.code(401).send({ error: 'Ссылка на поток недействительна' });
            }
            const provider = payload.p as ProviderId;
            if (!PROVIDER_IDS.includes(provider)) {
                return reply.code(400).send({ error: 'Неизвестный источник' });
            }
            const track: Track = {
                key: `${provider}:${payload.id}`,
                provider,
                id: payload.id,
                title: payload.title,
                artist: payload.artist,
                durationMs: payload.durationMs,
            };
            const context = contextForUser(request.database, request.secretBox, payload.u);

            let upstream: Response;
            let resolved: ResolvedStream;
            try {
                const opened = await openUpstream(request, track, context);
                upstream = opened.response;
                resolved = opened.resolved;
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                request.log.warn({ provider, id: payload.id }, `не удалось открыть поток: ${message}`);
                return reply.code(502).send({ error: message });
            }

            if (!upstream.ok && upstream.status !== 206) {
                await upstream.body?.cancel();
                if (upstream.status === 416) {
                    return reply.code(416).send({ error: 'Диапазон недоступен' });
                }
                if (upstream.status === 429) {
                    return reply.code(429).send({ error: 'Источник временно ограничил запросы' });
                }
                request.log.warn(
                    { provider, id: payload.id, status: upstream.status },
                    'источник отказал в потоке',
                );
                return reply.code(502).send({ error: `Источник ответил HTTP ${upstream.status}` });
            }

            await pipeUpstream(
                request,
                reply,
                upstream,
                resolved.mimeType,
                `${provider}:${payload.id}`,
            );
        },
    });

    app.route({
        method: ['GET', 'HEAD'],
        url: '/hls',
        handler: async (request, reply) => {
            const token = (request.query as { t?: string }).t;
            const payload = token ? verifyProxyToken(token) : null;
            if (!payload) {
                return reply.code(401).send({ error: 'Ссылка на поток недействительна' });
            }
            const target = new URL(payload.url);
            const playlistRequest = target.pathname.toLowerCase().endsWith('.m3u8');

            const headers: Record<string, string> = {
                'User-Agent': USER_AGENT,
                Accept: playlistRequest
                    ? 'application/vnd.apple.mpegurl, application/x-mpegURL, */*'
                    : '*/*',
            };
            if (!playlistRequest && typeof request.headers.range === 'string') {
                headers.Range = request.headers.range;
            }

            let upstream: Response;
            // Таймаут ограничивает только ожидание заголовков: сам сегмент
            // может качаться дольше, и обрывать его на 20-й секунде нельзя.
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 20000);
            try {
                upstream = await fetch(target, {
                    headers,
                    redirect: 'follow',
                    signal: controller.signal,
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return reply.code(502).send({ error: `Не удалось открыть HLS: ${message}` });
            } finally {
                clearTimeout(timer);
            }
            if (!upstream.ok) {
                await upstream.body?.cancel();
                return reply.code(502).send({ error: `Источник ответил HTTP ${upstream.status}` });
            }

            const contentType = (upstream.headers.get('content-type') ?? '').toLowerCase();
            if (!playlistRequest && !contentType.includes('mpegurl')) {
                await pipeUpstream(request, reply, upstream, contentType || undefined, 'hls');
                return;
            }

            const text = await upstream.text();
            if (!text.includes('#EXTM3U')) {
                return reply.code(502).send({ error: 'Источник вернул не HLS-плейлист' });
            }
            const rewrite = (value: string): string => {
                let absolute: string;
                try {
                    const resolved = new URL(value, upstream.url || target.toString());
                    if (resolved.protocol === 'data:') return value;
                    absolute = resolved.toString();
                } catch {
                    return value;
                }
                const childToken = createProxyToken(payload.u, absolute);
                return `/api/hls?t=${encodeURIComponent(childToken)}`;
            };
            const lines = text.split('\n').map((line) => {
                const trimmed = line.trim();
                if (!trimmed) {
                    return line;
                }
                if (trimmed.startsWith('#')) {
                    return line.replace(
                        /URI="([^"]+)"/g,
                        (_match: string, value: string) => `URI="${rewrite(value)}"`,
                    );
                }
                return rewrite(trimmed);
            });
            reply.header('Content-Type', 'application/vnd.apple.mpegurl');
            reply.header('Cache-Control', 'no-store');
            return reply.send(lines.join('\n'));
        },
    });

    app.get('/image', async (request, reply) => {
        const raw = (request.query as { u?: string }).u;
        if (!raw) {
            return reply.code(400).send({ error: 'Не указан адрес изображения' });
        }
        if (raw.length > 3000) {
            return reply.code(400).send({ error: 'Слишком длинный адрес' });
        }
        let url: URL;
        try {
            url = new URL(raw);
        } catch {
            return reply.code(400).send({ error: 'Некорректный адрес' });
        }
        if (url.protocol !== 'https:' || !isAllowedImageHost(url.hostname)) {
            return reply.code(403).send({ error: 'Этот домен не разрешён' });
        }
        try {
            const response = await fetchThroughTunnel(url.toString(), {
                headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
                redirect: 'follow',
                signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) {
                return reply.code(502).send({ error: `Изображение недоступно (HTTP ${response.status})` });
            }
            const contentType = response.headers.get('content-type') ?? '';
            if (!contentType.startsWith('image/')) {
                return reply.code(502).send({ error: 'Ответ не является изображением' });
            }
            const length = Number(response.headers.get('content-length') ?? 0);
            if (length > 15 * 1024 * 1024) {
                return reply.code(502).send({ error: 'Изображение слишком большое' });
            }
            const buffer = Buffer.from(await response.arrayBuffer());
            reply.header('Content-Type', contentType);
            reply.header('Cache-Control', 'public, max-age=86400');
            return reply.send(buffer);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return reply.code(502).send({ error: `Не удалось загрузить изображение: ${message}` });
        }
    });
}
