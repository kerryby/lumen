import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Track } from '../shared/types';
import { filterTracks } from '../src/lib/track-filters';
import { recommendationsQuerySchema } from '../server/schemas';

(globalThis as typeof globalThis & { React: typeof React }).React = React;
globalThis.Audio = class { addEventListener() {} } as unknown as typeof Audio;
globalThis.window = { setInterval: () => 0 } as unknown as Window & typeof globalThis;
const { SearchView } = await import('../src/views/SearchView');
const { RecommendationsView } = await import('../src/views/RecommendationsView');

const track = { key: 'youtube:1', id: '1', provider: 'youtube', title: 'Song', artist: 'Artist', durationMs: 1000 } as Track;
const noop = () => {};
const filters = { language: 'all' as const, familiarity: 'all' as const, onLanguageChange: noop, onFamiliarityChange: noop };
const search = renderToStaticMarkup(<SearchView query="song" providers={['soundcloud']} result={{ tracks: [track], errors: { youtube: 'old error' }, tookMs: 1 }} loading={false} error={null} onSuggestion={noop} onRetry={noop} {...filters} />);
assert.match(search, /0 треков/);
assert.doesNotMatch(search, /old error/);
assert.match(search, /Ничего не нашлось/);

const recommendations = renderToStaticMarkup(<RecommendationsView tracks={[]} reason="" loading={false} loadingMore={false} hasMore error={null} onRefresh={noop} onLoadMore={noop} onNavigateSearch={noop} type="library" album={null} onTypeChange={noop} onAlbumChange={noop} {...filters} />);
assert.match(recommendations, /Фильтры/);
assert.match(recommendations, /Обновить/);
assert.match(recommendations, /Показать ещё/);
assert.doesNotMatch(recommendations, /Пока нечего рекомендовать/);
assert.deepEqual(filterTracks([track], 'en', 'familiar', new Set([track.key])), [track]);
assert.deepEqual(filterTracks([track], 'ru', 'all', new Set()), []);
assert.deepEqual(filterTracks([track], 'all', 'unknown', new Set([track.key])), []);
assert.equal(recommendationsQuerySchema.parse({}).type, 'library');
assert.equal(recommendationsQuerySchema.safeParse({ type: 'album' }).success, false);
assert.equal(recommendationsQuerySchema.safeParse({ type: 'album', album: 'Album', artist: 'Artist' }).success, true);
assert.equal(recommendationsQuerySchema.safeParse({ type: 'popular' }).success, true);
assert.equal(recommendationsQuerySchema.safeParse({ type: 'other' }).success, false);
console.log('Search and recommendation checks passed');
