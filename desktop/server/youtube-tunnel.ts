import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { Readable } from 'node:stream';
import tls from 'node:tls';

/**
 * Локальный туннель для YouTube.
 *
 * В некоторых сетях провайдер блокирует youtube.com по имени в TLS
 * ClientHello: TCP-соединение устанавливается, а дальше пакеты молча
 * теряются. Классический обход — разбить первый TLS-пакет на несколько
 * записей (TLS record fragmentation): DPI видит только начало рукопожатия,
 * а сервер спокойно собирает ClientHello обратно.
 *
 * Туннель поднимается на 127.0.0.1 и работает как обычный HTTP CONNECT
 * прокси: его используют и запросы Lumen, и yt-dlp (`--proxy`).
 */

const FRAGMENT_SIZES = [1, 2, 3, 5, 8];
const REQUEST_TIMEOUT_MS = 20000;

interface Tunnel {
    port: number;
    agent: https.Agent;
}

let tunnelPromise: Promise<Tunnel | null> | null = null;

function fragmentClientHello(chunk: Buffer): Buffer[] {
    // Разбиваем только первый TLS-пакет (рукопожатие). Всё остальное
    // уходит как есть: дробить каждый пакет незачем и вредно для скорости.
    if (chunk.length < 5 || chunk[0] !== 0x16) {
        return [chunk];
    }
    const length = chunk.readUInt16BE(3);
    const payload = chunk.subarray(5, 5 + length);
    const rest = chunk.subarray(5 + length);
    const parts: Buffer[] = [];
    let offset = 0;
    for (const size of FRAGMENT_SIZES) {
        if (offset >= payload.length) break;
        const part = payload.subarray(offset, offset + size);
        offset += size;
        const header = Buffer.from([0x16, chunk[1], chunk[2], 0, 0]);
        header.writeUInt16BE(part.length, 3);
        parts.push(Buffer.concat([header, part]));
    }
    if (offset < payload.length) {
        const part = payload.subarray(offset);
        const header = Buffer.from([0x16, chunk[1], chunk[2], 0, 0]);
        header.writeUInt16BE(part.length, 3);
        parts.push(Buffer.concat([header, part]));
    }
    if (rest.length > 0) {
        parts.push(rest);
    }
    return parts;
}

const TUNNEL_CONNECT_TIMEOUT_MS = 10000;

class TunnelAgent extends https.Agent {
    constructor(private readonly tunnelPort: number) {
        super({ keepAlive: true, maxSockets: 16, maxFreeSockets: 8 });
    }

    override createConnection(
        options: https.RequestOptions,
        callback?: (error: Error | null, stream: Duplex) => void,
    ): undefined {
        // Callback обязан быть вызван ровно один раз и при любом исходе.
        // Иначе отменённый запрос (пользователь переключил трек) оставляет
        // промис висеть навсегда: сокета ещё нет, а ошибки уже не будет.
        let settled = false;
        let timer: NodeJS.Timeout | null = null;
        const done = (error: Error | null, stream?: Duplex): void => {
            if (settled) {
                if (stream) stream.destroy();
                return;
            }
            settled = true;
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            callback?.(error, stream as Duplex);
        };
        const host = String(options.host ?? options.hostname ?? '');
        const port = Number(options.port ?? 443);
        const socket = net.connect(this.tunnelPort, '127.0.0.1');
        timer = setTimeout(() => {
            socket.destroy();
            done(new Error('Туннель не подключился вовремя'));
        }, TUNNEL_CONNECT_TIMEOUT_MS);
        socket.once('close', () => done(new Error('Туннель закрыт до установки соединения')));
        socket.once('connect', () => {
            socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}\r\n\r\n`);
            let buffer = '';
            const onData = (chunk: Buffer): void => {
                buffer += chunk.toString('latin1');
                const end = buffer.indexOf('\r\n\r\n');
                if (end === -1) return;
                socket.removeListener('data', onData);
                const status = Number(buffer.slice(9, 12));
                if (status !== 200) {
                    socket.destroy();
                    done(new Error(`Туннель ответил HTTP ${status}`));
                    return;
                }
                const rest = Buffer.from(buffer.slice(end + 4), 'latin1');
                if (rest.length > 0) {
                    socket.unshift(rest);
                }
                const tlsSocket = tls.connect({
                    socket,
                    servername: host,
                    ALPNProtocols: ['http/1.1'],
                });
                tlsSocket.once('secureConnect', () => done(null, tlsSocket));
                tlsSocket.once('error', (error) => done(error));
            };
            socket.on('data', onData);
        });
        socket.once('error', (error) => done(error));
        return undefined;
    }
}

function startTunnel(): Promise<Tunnel | null> {
    return new Promise((resolve) => {
        const server = http.createServer((_request, response) => {
            response.writeHead(405);
            response.end();
        });

        server.on('connect', (request, clientSocket, head) => {
            const target = request.url ?? '';
            const separator = target.lastIndexOf(':');
            if (separator <= 0) {
                clientSocket.destroy();
                return;
            }
            const host = target.slice(0, separator).replace(/^\[|\]$/g, '');
            const port = Number(target.slice(separator + 1));
            if (!host || !Number.isFinite(port) || port <= 0) {
                clientSocket.destroy();
                return;
            }

            const upstream = net.connect(port, host, () => {
                clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                let fragmented = false;
                const forward = (data: Buffer): void => {
                    if (!fragmented) {
                        fragmented = true;
                        const parts = fragmentClientHello(data);
                        parts.forEach((part, index) => {
                            setTimeout(() => {
                                if (!upstream.destroyed) upstream.write(part);
                            }, index * 4);
                        });
                        return;
                    }
                    upstream.write(data);
                };
                if (head.length > 0) {
                    forward(head);
                }
                clientSocket.on('data', forward);
                upstream.on('data', (chunk) => {
                    if (!clientSocket.destroyed) clientSocket.write(chunk);
                });
                upstream.on('close', () => clientSocket.destroy());
                upstream.on('error', () => clientSocket.destroy());
            });
            upstream.on('error', () => clientSocket.destroy());
            clientSocket.on('error', () => upstream.destroy());
        });

        server.once('error', () => resolve(null));
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                server.close();
                resolve(null);
                return;
            }
            server.unref();
            resolve({ port: address.port, agent: new TunnelAgent(address.port) });
        });
    });
}

/** Готовый HTTP-прокси для yt-dlp или null, если туннель не поднялся. */
export async function getTunnelProxyUrl(): Promise<string | null> {
    if (!tunnelPromise) {
        tunnelPromise = startTunnel().catch(() => null);
    }
    const tunnel = await tunnelPromise;
    return tunnel ? `http://127.0.0.1:${tunnel.port}` : null;
}

/** Домены YouTube, к которым имеет смысл ходить через туннель. */
export function needsTunnel(url: string): boolean {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return (
            host === 'youtube.com' ||
            host.endsWith('.youtube.com') ||
            host === 'youtu.be' ||
            host.endsWith('.googlevideo.com') ||
            host.endsWith('.ytimg.com') ||
            host.endsWith('.ggpht.com') ||
            host.endsWith('.googleusercontent.com')
        );
    } catch {
        return false;
    }
}

function headersFromRequest(init: RequestInit): Record<string, string> {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => {
        headers[name] = value;
    });
    return headers;
}

function singleRequest(url: URL, init: RequestInit, tunnel: Tunnel): Promise<Response> {
    return new Promise((resolve, reject) => {
        const method = (init.method ?? 'GET').toUpperCase();
        const request = https.request(
            url,
            { method, headers: headersFromRequest(init), agent: tunnel.agent },
            (response) => {
                const responseHeaders = new Headers();
                for (const [name, value] of Object.entries(response.headers)) {
                    if (value === undefined) continue;
                    if (Array.isArray(value)) {
                        for (const item of value) responseHeaders.append(name, item);
                    } else {
                        responseHeaders.set(name, value);
                    }
                }
                const status = response.statusCode ?? 0;
                const body =
                    method === 'HEAD' || status === 204 || status === 304
                        ? null
                        : (Readable.toWeb(response) as ReadableStream<Uint8Array>);
                resolve(new Response(body, { status, headers: responseHeaders }));
            },
        );

        request.setTimeout(REQUEST_TIMEOUT_MS, () => {
            request.destroy(new Error('YouTube не ответил вовремя'));
        });
        request.on('error', reject);

        const signal = init.signal;
        if (signal) {
            if (signal.aborted) {
                request.destroy(new Error('Запрос отменён'));
            } else {
                const onAbort = (): void => {
                    request.destroy(new Error('Запрос отменён'));
                };
                signal.addEventListener('abort', onAbort, { once: true });
                request.on('close', () => signal.removeEventListener('abort', onAbort));
            }
        }

        const body = init.body;
        if (typeof body === 'string' || Buffer.isBuffer(body) || body instanceof Uint8Array) {
            request.write(body);
        }
        request.end();
    });
}

/**
 * fetch(), который к доменам YouTube ходит через туннель, а к остальным —
 * напрямую. Возвращает обычный Response, поэтому вызывающему коду не нужно
 * знать про прокси.
 */
export async function fetchThroughTunnel(
    input: string,
    init: RequestInit = {},
): Promise<Response> {
    if (!needsTunnel(input)) {
        return fetch(input, init);
    }
    const proxyUrl = await getTunnelProxyUrl();
    if (!proxyUrl) {
        return fetch(input, init);
    }
    const tunnel = await tunnelPromise;
    if (!tunnel) {
        return fetch(input, init);
    }

    let url = new URL(input);
    let current = init;
    for (let hop = 0; hop < 5; hop += 1) {
        const response = await singleRequest(url, current, tunnel);
        const location = response.headers.get('location');
        const redirectable = [301, 302, 303, 307, 308].includes(response.status);
        if (!redirectable || !location || current.redirect === 'manual') {
            return response;
        }
        await response.body?.cancel().catch(() => undefined);
        url = new URL(location, url);
        if (response.status === 303) {
            current = { ...current, method: 'GET', body: undefined };
        }
    }
    throw new Error('Слишком много перенаправлений YouTube');
}
