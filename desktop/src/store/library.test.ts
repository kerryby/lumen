import assert from 'node:assert/strict';
import test from 'node:test';
import type { Track } from '../../shared/types';
import { api } from '../lib/api';
import { useLibraryStore } from './library';

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

const track = (key: string) => ({ key } as Track);

test('failed toggle preserves a concurrent successful toggle', async () => {
    useLibraryStore.getState().reset();
    const first = deferred<{ track: Track }>();
    const second = deferred<{ track: Track }>();
    const original = api.like;
    api.like = (item) => item.key === 'a' ? first.promise : second.promise;
    try {
        const a = useLibraryStore.getState().toggle(track('a'));
        const b = useLibraryStore.getState().toggle(track('b'));
        second.resolve({ track: track('b') });
        await b;
        first.reject(new Error('failed'));
        await a;
        assert.deepEqual(useLibraryStore.getState().tracks.map((item) => item.key), ['b']);
        assert.deepEqual([...useLibraryStore.getState().keys], ['b']);
    } finally { api.like = original; }
});

test('old account responses cannot repopulate the store after reset', async () => {
    useLibraryStore.getState().reset();
    const pending = deferred<{ tracks: Track[] }>();
    const oldLibrary = api.library;
    const oldPlaylists = api.playlists;
    api.library = () => pending.promise;
    api.playlists = async () => ({ playlists: [] });
    try {
        const loading = useLibraryStore.getState().load();
        useLibraryStore.getState().reset();
        pending.resolve({ tracks: [track('private')] });
        await loading;
        assert.deepEqual(useLibraryStore.getState().tracks, []);
        assert.equal(useLibraryStore.getState().status, 'idle');
    } finally { api.library = oldLibrary; api.playlists = oldPlaylists; }
});

test('stale load does not overwrite an intervening toggle', async () => {
    useLibraryStore.getState().reset();
    const pending = deferred<{ tracks: Track[] }>();
    const oldLibrary = api.library;
    const oldPlaylists = api.playlists;
    const oldLike = api.like;
    api.library = () => pending.promise;
    api.playlists = async () => ({ playlists: [] });
    api.like = async (item) => ({ track: item });
    try {
        const loading = useLibraryStore.getState().load();
        await useLibraryStore.getState().toggle(track('new'));
        pending.resolve({ tracks: [] });
        await loading;
        assert.deepEqual(useLibraryStore.getState().tracks.map((item) => item.key), ['new']);
    } finally { api.library = oldLibrary; api.playlists = oldPlaylists; api.like = oldLike; }
});
