import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveStream, searchAll } from '../server/providers/index';
import { yandexProvider } from '../server/providers/yandex';
import type { ProviderContext } from '../server/providers/types';
import type { Track } from '../shared/types';

test('provider caches isolate credentials and forced refresh invalidates only its own entry', async () => {
    const originalResolve = yandexProvider.resolve;
    const originalSearch = yandexProvider.search;
    let resolves = 0;
    let searches = 0;
    let fail = false;
    const track: Track = {
        key: 'yandex:cache-test', provider: 'yandex', id: 'cache-test',
        title: 'test', artist: 'test', durationMs: 0,
    };
    const a: ProviderContext = { quality: 'high', yandexToken: 'token-a' };
    const b: ProviderContext = { quality: 'high', yandexToken: 'token-b' };
    yandexProvider.resolve = async (_track, context) => {
        resolves++;
        if (fail) throw new Error('refresh failed');
        return { kind: 'file', url: `https://example.com/${context.yandexToken}/${resolves}` };
    };
    yandexProvider.search = async (_query, _limit, context) => {
        searches++;
        return [{ ...track, title: context.yandexToken ?? 'anonymous' }];
    };
    try {
        const first = await resolveStream(track, a);
        assert.deepEqual(await resolveStream(track, a), first);
        const second = await resolveStream(track, b);
        assert.notEqual(first.url, second.url);
        assert.equal(resolves, 2);
        assert.equal((await searchAll('cache-test', ['yandex'], 1, a)).tracks[0]?.title, 'token-a');
        assert.equal((await searchAll('cache-test', ['yandex'], 1, b)).tracks[0]?.title, 'token-b');
        await searchAll('cache-test', ['yandex'], 1, a);
        assert.equal(searches, 2);
        const refreshed = await resolveStream(track, a, true);
        assert.notEqual(refreshed.url, first.url);
        assert.deepEqual(await resolveStream(track, b), second);
        fail = true;
        await assert.rejects(resolveStream(track, a, true), /refresh failed/);
        fail = false;
        const afterFailure = await resolveStream(track, a);
        assert.notEqual(afterFailure.url, refreshed.url);
        assert.deepEqual(await resolveStream(track, b), second);
    } finally {
        yandexProvider.resolve = originalResolve;
        yandexProvider.search = originalSearch;
    }
});
