import path from 'node:path';
import { configureTools } from '../server/tools';
import { resolveStream, searchAll } from '../server/providers';
import type { ProviderId, Track } from '../shared/types';

configureTools({
    dirs: process.platform === 'linux'
        ? [path.join(process.env.HOME ?? '', '.local', 'bin')]
        : [path.join(process.env.LOCALAPPDATA ?? '', 'Lumen', 'bin')],
});

const context = { quality: 'best' as const };
const providers: ProviderId[] = ['youtube', 'soundcloud', 'spotify', 'yandex'];
const started = Date.now();
const result = await searchAll('adele', providers, 5, context);
console.log('search took', Date.now() - started, 'ms');
console.log('errors:', result.errors);

for (const id of providers) {
    const tracks = result.tracks.filter((track) => track.provider === id);
    console.log(
        `\n${id}: ${tracks.length}`,
        tracks.slice(0, 3).map((track) => ({
            title: track.title,
            artist: track.artist,
            quality: track.quality,
            id: track.id,
        })),
    );
}

async function probe(track: Track): Promise<void> {
    const startedAt = Date.now();
    try {
        const stream = await resolveStream(track, context, true);
        console.log(
            `\nresolve ${track.provider} (${Date.now() - startedAt}ms):`,
            stream.kind,
            stream.mimeType,
            stream.quality,
        );
        console.log('url:', stream.url.slice(0, 160));
        if (stream.kind === 'hls') {
            const playlist = await fetch(stream.url, { signal: AbortSignal.timeout(30000) }).then((r) =>
                r.text(),
            );
            const line = playlist
                .split('\n')
                .map((entry) => entry.trim())
                .find((entry) => entry && !entry.startsWith('#'));
            if (!line) {
                console.log('  no segment in playlist');
                return;
            }
            const segmentUrl = new URL(line, stream.url).toString();
            const audio = await fetch(segmentUrl, {
                headers: { Range: 'bytes=0-2047' },
                signal: AbortSignal.timeout(30000),
            });
            console.log(
                '  segment:',
                audio.status,
                audio.headers.get('content-type'),
                audio.headers.get('content-length'),
            );
        } else {
            const audio = await fetch(stream.url, {
                headers: { Range: 'bytes=0-2047' },
                signal: AbortSignal.timeout(30000),
            });
            console.log(
                '  audio:',
                audio.status,
                audio.headers.get('content-type'),
                audio.headers.get('content-length'),
            );
        }
    } catch (error) {
        console.log(`\nresolve ${track.provider} ERROR:`, error instanceof Error ? error.message : error);
    }
}

for (const id of ['soundcloud', 'spotify', 'yandex', 'youtube'] as ProviderId[]) {
    const track = result.tracks.find((entry) => entry.provider === id);
    if (track) {
        await probe(track);
    }
}
