import { fetchThroughTunnel } from '../youtube-tunnel';
import { USER_AGENT } from './http';

const PROBE_BYTES = 4096;
const SEEK_OFFSET = 65536;
const TIMEOUT_MS = 3500;

async function probeRange(url: string, start: number, signal?: AbortSignal): Promise<number | null> {
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
        const response = await fetchThroughTunnel(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity', Range: `bytes=${start}-` },
            redirect: 'follow',
            signal: controller.signal,
        });
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get('content-range') ?? '');
        if (response.status !== 206 || !response.body || !range) {
            void response.body?.cancel().catch(() => undefined);
            return null;
        }
        const [, first, last, totalText] = range;
        const total = Number(totalText);
        const end = Number(last);
        if (Number(first) !== start || !Number.isSafeInteger(total) || end < start || end >= total || end - start + 1 < PROBE_BYTES) {
            void response.body.cancel().catch(() => undefined);
            return null;
        }
        reader = response.body.getReader();
        let received = 0;
        while (received < PROBE_BYTES) {
            const { done, value } = await reader.read();
            if (done) return null;
            received += value.byteLength;
        }
        return total;
    } catch {
        return null;
    } finally {
        if (reader) void reader.cancel().catch(() => undefined);
        controller.abort();
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}

export async function isYoutubeStreamPlayable(url: string, signal?: AbortSignal): Promise<boolean> {
    // Retry once: a brief network failure should not disqualify an otherwise valid client.
    for (let attempt = 0; attempt < 2; attempt += 1) {
        if (signal?.aborted) return false;
        const total = await probeRange(url, 0, signal);
        if (total === null || total < SEEK_OFFSET + PROBE_BYTES) continue;
        const seekTotal = await probeRange(url, SEEK_OFFSET, signal);
        if (seekTotal === total) return true;
    }
    return false;
}
