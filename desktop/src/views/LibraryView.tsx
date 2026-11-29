import { useEffect, useState } from 'react';
import type { Track } from '../../shared/types';
import { api } from '../lib/api';
import { plural } from '../lib/format';
import { shuffleCopy } from '../lib/shuffle';
import { useLibraryStore } from '../store/library';
import { usePlayerStore } from '../store/player';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { SkeletonRows } from '../components/Skeleton';
import { TrackRow } from '../components/TrackRow';

type Tab = 'liked' | 'history';

interface LibraryViewProps {
    onNavigateSearch: () => void;
}

export function LibraryView({ onNavigateSearch }: LibraryViewProps) {
    const tracks = useLibraryStore((state) => state.tracks);
    const playlists = useLibraryStore((state) => state.playlists);
    const selectedPlaylist = useLibraryStore((state) => state.selectedPlaylist);
    const selectPlaylist = useLibraryStore((state) => state.selectPlaylist);
    const deletePlaylist = useLibraryStore((state) => state.deletePlaylist);
    const addPlaylistTrack = useLibraryStore((state) => state.addPlaylistTrack);
    const removePlaylistTrack = useLibraryStore((state) => state.removePlaylistTrack);
    const reorder = useLibraryStore((state) => state.reorder);
    const playlist = playlists.find((item) => item.id === selectedPlaylist);
    const status = useLibraryStore((state) => state.status);
    const load = useLibraryStore((state) => state.load);
    const playFromList = usePlayerStore((state) => state.playFromList);
    const [tab, setTab] = useState<Tab>('liked');
    const [history, setHistory] = useState<Track[]>([]);
    const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
    const [historyError, setHistoryError] = useState<string | null>(null);

    useEffect(() => {
        if (status === 'idle') {
            void load();
        }
    }, [status, load]);

    useEffect(() => {
        if (tab !== 'history') {
            return undefined;
        }
        let cancelled = false;
        setHistoryStatus('loading');
        setHistoryError(null);
        void api
            .history(40)
            .then(({ tracks: historyTracks }) => {
                if (cancelled) return;
                setHistory(historyTracks);
                setHistoryStatus('ready');
            })
            .catch((error: unknown) => {
                if (cancelled) return;
                setHistoryError(
                    error instanceof Error ? error.message : 'Не удалось загрузить историю',
                );
                setHistoryStatus('ready');
            });
        return () => {
            cancelled = true;
        };
    }, [tab]);

    const visible = playlist ? playlist.tracks : tab === 'liked' ? tracks : history;
    const loading = playlist ? false :
        tab === 'liked' ? status === 'loading' && tracks.length === 0 : historyStatus === 'loading';

    const playAll = (shuffle: boolean): void => {
        if (visible.length === 0) return;
        const queue = shuffle ? shuffleCopy(visible) : visible;
        const first = queue[0];
        if (first) {
            void playFromList(queue, first);
        }
    };

    return (
        <div className="view library-view">
            <header className="view-header">
                <div>
                    <h1>{playlist?.name ?? 'Библиотека'}</h1>
                    <p>
                        {tracks.length > 0
                            ? `${tracks.length} ${plural(tracks.length, 'любимый трек', 'любимых трека', 'любимых треков')} — всё, что вы сохранили`
                            : 'Сохраняйте треки, чтобы они всегда были под рукой'}
                    </p>
                </div>
                <div className="view-header-actions">
                    {playlist ? <button type="button" className="button button-ghost button-small" onClick={() => { if (window.confirm(`Удалить плейлист «${playlist.name}»?`)) void deletePlaylist(playlist.id); }}>Удалить плейлист</button> : null}
                    <button
                        type="button"
                        className="button button-ghost button-small"
                        disabled={visible.length === 0}
                        onClick={() => playAll(true)}
                    >
                        <Icon name="shuffle" size={15} />
                        Перемешать
                    </button>
                    <button
                        type="button"
                        className="button button-accent button-small"
                        disabled={visible.length === 0}
                        onClick={() => playAll(false)}
                    >
                        <Icon name="play" size={14} />
                        Играть всё
                    </button>
                </div>
            </header>

            {!playlist ? <div className="library-tabs" role="tablist" aria-label="Разделы библиотеки">
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'liked'}
                    className={tab === 'liked' ? 'is-active' : ''}
                    onClick={() => setTab('liked')}
                >
                    <Icon name="heartFilled" size={16} />
                    Мне нравится
                    <span className="tab-count">{tracks.length}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'history'}
                    className={tab === 'history' ? 'is-active' : ''}
                    onClick={() => setTab('history')}
                >
                    <Icon name="headphones" size={16} />
                    Недавнее
                </button>
            </div> : <button type="button" className="text-button" onClick={() => selectPlaylist(null)}>К библиотеке</button>}

            {historyError && !playlist && tab === 'history' ? (
                <div className="inline-error" role="alert">
                    <Icon name="close" size={16} />
                    <span>{historyError}</span>
                    <button
                        type="button"
                        className="text-button"
                        onClick={() => setTab('liked')}
                    >
                        К любимым
                    </button>
                </div>
            ) : null}

            {loading ? <SkeletonRows count={7} /> : null}

            {!loading && !playlist && tab === 'liked' && tracks.length === 0 ? (
                <EmptyState
                    icon="heart"
                    title="Пока пусто"
                    description="Нажмите на сердечко у трека — он появится здесь и повлияет на рекомендации."
                    action={{ label: 'Найти музыку', onClick: onNavigateSearch }}
                />
            ) : null}

            {!loading && !playlist && tab === 'history' && history.length === 0 && !historyError ? (
                <EmptyState
                    icon="headphones"
                    title="Вы ещё ничего не слушали"
                    description="История появится здесь после первого запуска трека."
                    action={{ label: 'Открыть поиск', onClick: onNavigateSearch }}
                />
            ) : null}

            {!loading && playlist && visible.length === 0 ? (
                <EmptyState icon="library" title="Плейлист пуст" description="Добавьте треки из библиотеки или недавнего." action={{ label: 'К библиотеке', onClick: () => selectPlaylist(null) }} />
            ) : null}

            {!loading && visible.length > 0 ? (
                <div className="track-list library-list">
                    {visible.map((track, index) => (
                        <div key={`${track.key}-${index}`}>
                            <TrackRow track={track} queue={visible} index={index} compact />
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                                {playlist ? <button type="button" className="text-button" onClick={() => void removePlaylistTrack(playlist.id, track)}>Удалить из плейлиста</button> : <>
                                    {tab === 'liked' ? <>
                                        <button type="button" className="text-button" disabled={index === 0} aria-label="Переместить выше" onClick={() => void reorder(index, index - 1)}>↑</button>
                                        <button type="button" className="text-button" disabled={index === visible.length - 1} aria-label="Переместить ниже" onClick={() => void reorder(index, index + 1)}>↓</button>
                                    </> : null}
                                    {playlists.length ? <select aria-label="Добавить в плейлист" value="" onChange={(event) => { if (event.target.value) void addPlaylistTrack(event.target.value, track); }}>
                                        <option value="">В плейлист…</option>
                                        {playlists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                                    </select> : null}
                                </>}
                            </div>
                        </div>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
