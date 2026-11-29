import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer, type RequestListener } from 'node:http';
import { isYoutubeStreamPlayable } from './youtube-probe';

async function withServer(handler: RequestListener, run: (url: string) => Promise<void>): Promise<void> {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('No address');
        await run(`http://127.0.0.1:${address.port}/audio`);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

test('accepts open-ended initial and seek ranges', async () => {
    const ranges: string[] = [];
    await withServer((req, res) => {
        ranges.push(req.headers.range ?? '');
        const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1]);
        res.writeHead(206, { 'Content-Range': `bytes ${start}-99999/100000` });
        res.end(Buffer.alloc(10000));
    }, async (url) => assert.equal(await isYoutubeStreamPlayable(url), true));
    assert.deepEqual(ranges, ['bytes=0-', 'bytes=65536-']);
});

test('rejects successful bounded-only or broken seek responses', async () => {
    await withServer((req, res) => {
        if (req.headers.range === 'bytes=0-') {
            res.writeHead(206, { 'Content-Range': 'bytes 0-99999/100000' });
        } else {
            res.writeHead(200);
        }
        res.end(Buffer.alloc(10000));
    }, async (url) => assert.equal(await isYoutubeStreamPlayable(url), false));
});

test('retries transient failures', async () => {
    let requests = 0;
    await withServer((req, res) => {
        requests++;
        if (requests === 1) { res.writeHead(503); res.end(); return; }
        const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1]);
        res.writeHead(206, { 'Content-Range': `bytes ${start}-99999/100000` });
        res.end(Buffer.alloc(10000));
    }, async (url) => assert.equal(await isYoutubeStreamPlayable(url), true));
    assert.equal(requests, 3);
});
