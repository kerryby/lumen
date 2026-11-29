import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server';
import { configureTools } from '../server/tools';
import type { ProviderId, Track } from '../shared/types';

const toolDirs = process.platform === 'linux'
    ? [path.join(process.env.HOME ?? '', '.local', 'bin')]
    : [path.join(process.env.LOCALAPPDATA ?? '', 'Lumen', 'bin')];
configureTools({ dirs: toolDirs });

const dataDir = mkdtempSync(path.join(os.tmpdir(), 'lumen-e2e-'));
const port = 47999;
const base = `http://127.0.0.1:${port}`;

const app = await createServer({
    dataDir,
    staticDir: path.resolve('dist'),
    version: '0.1.0',
    toolDirs,
});

await app.listen({ port, host: '127.0.0.1' });

let cookie = '';

async function api<T>(pathname: string, init?: RequestInit): Promise<T> {
    const response = await fetch(base + pathname, {
        ...init,
        headers: {
            ...(init?.headers ?? {}),
            ...(cookie ? { cookie } : {}),
        },
    });
    const text = await response.text();
    if (!response.ok) {
        throw new Error(`${pathname} HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    return text ? (JSON.parse(text) as T) : (undefined as T);
}

try {
    const register = await fetch(base + '/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'e2e_user', password: 'test12345', displayName: 'E2E' }),
    });
    const setCookie = register.headers.get('set-cookie');
    if (!register.ok || !setCookie) {
        throw new Error(`register failed ${register.status}: ${await register.text()}`);
    }
    cookie = setCookie.split(';')[0];

    const services = await api<{ status: Record<string, { configured: boolean; mode?: string; detail?: string }> }>(
        '/api/services',
    );
    console.log('services:');
    for (const [id, info] of Object.entries(services.status)) {
        console.log(' ', id, info.configured, info.mode ?? '', '—', info.detail ?? '');
    }

    const providers: ProviderId[] = ['youtube', 'soundcloud', 'spotify', 'yandex'];
    const search = await api<{ tracks: Track[]; errors: Record<string, string> }>(
        `/api/search?q=${encodeURIComponent('adele hello')}&providers=${providers.join(',')}&limit=3`,
    );
    console.log('\nsearch errors:', search.errors);
    for (const id of providers) {
        const tracks = search.tracks.filter((track) => track.provider === id);
        console.log(` ${id}: ${tracks.length}`, tracks.map((t) => `${t.artist} — ${t.title}`).slice(0, 2));
    }

    // Даём серверу время на фоновую подготовку первого трека.
    await new Promise((resolve) => setTimeout(resolve, 8000));

    for (const id of providers) {
        const track = search.tracks.find((entry) => entry.provider === id);
        if (!track) {
            console.log(`\nplay ${id}: НЕТ ТРЕКА`);
            continue;
        }
        const started = Date.now();
        const play = await api<{ source: { kind: string; url: string; quality?: string } }>('/api/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ track }),
        });
        console.log(
            `\nplay ${id} (${Date.now() - started}ms):`,
            play.source.kind,
            play.source.quality,
            play.source.url.slice(0, 60),
        );

        const stream = await fetch(base + play.source.url, {
            headers: { Range: 'bytes=0-4095' },
            signal: AbortSignal.timeout(60000),
        });
        console.log(
            '  stream:',
            stream.status,
            stream.headers.get('content-type'),
            stream.headers.get('content-length'),
        );
        const chunk = await stream.arrayBuffer();
        console.log('  bytes:', chunk.byteLength);
    }
} finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
}
