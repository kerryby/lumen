import type { Track } from '../../shared/types';
import { formatDuration } from '../lib/format';
import { useIsLiked, useLibraryStore } from '../store/library';
import { usePlayerStore } from '../store/player';
import { Artwork } from './Artwork';
import { EqualizerBars } from './EqualizerBars';
import { Icon } from './Icon';
import { ProviderBadge } from './ProviderBadge';

interface TrackRowProps {
    track: Track;
    queue: Track[];
    index?: number;
    compact?: boolean;
}

export function TrackRow({ track, queue, index = 0, compact = false }: TrackRowProps) {
    const currentKey = usePlayerStore((state) => state.currentTrack?.key);
    const isPlaying = usePlayerStore((state) => state.isPlaying);
    const playFromList = usePlayerStore((state) => state.playFromList);
    const addToQueue = usePlayerStore((state) => state.addToQueue);
    const liked = useIsLiked(track.key);
    const busy = useLibraryStore((state) => state.busy.has(track.key));
    const toggleLike = useLibraryStore((state) => state.toggle);
    const playlists = useLibraryStore((state) => state.playlists);
    const addPlaylistTrack = useLibraryStore((state) => state.addPlaylistTrack);
    const isCurrent = currentKey === track.key;

    const play = (): void => {
        void playFromList(queue, track);
    };

    return (
        <div
            className={`track-row ${isCurrent ? 'is-current' : ''} ${compact ? 'is-compact' : ''}`}
            role="button"
            tabIndex={0}
            onClick={play}
            onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    play();
                }
            }}
        >
            <div className="track-index">
                {isCurrent && isPlaying ? (
                    <EqualizerBars />
                ) : isCurrent ? (
                    <Icon name="volume" size={15} />
                ) : (
                    <span>{index + 1}</span>
                )}
            </div>
            <div className="track-art-wrap">
                <Artwork
                    url={track.artworkUrl}
                    provider={track.provider}
                    alt={track.title}
                    rounded="md"
                    className="track-art"
                />
                <span className="track-art-play">
                    {isCurrent && isPlaying ? <Icon name="pause" size={16} /> : <Icon name="play" size={16} />}
                </span>
            </div>
            <div className="track-main">
                <div className="track-title" title={track.title}>
                    {track.title}
                    {track.preview ? <span className="preview-chip">превью</span> : null}
                </div>
                <div className="track-sub" title={`${track.artist}${track.album ? ` · ${track.album}` : ''}`}>
                    {track.artist}
                    {track.album ? ` · ${track.album}` : ''}
                </div>
            </div>
            <div className="track-quality">{track.quality}</div>
            <ProviderBadge provider={track.provider} compact />
            <div className="track-duration">{formatDuration(track.durationMs)}</div>
            <div className="track-actions">
                {playlists.length > 0 ? (
                    <select
                        aria-label="Добавить в плейлист"
                        title="Добавить в плейлист"
                        value=""
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        onChange={(event) => {
                            event.stopPropagation();
                            if (event.target.value) void addPlaylistTrack(event.target.value, track);
                        }}
                    >
                        <option value="">В плейлист…</option>
                        {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
                    </select>
                ) : null}
                <button
                    type="button"
                    className={`icon-button ${liked ? 'is-liked' : ''}`}
                    title={liked ? 'Убрать из библиотеки' : 'Добавить в библиотеку'}
                    aria-label={liked ? 'Убрать из библиотеки' : 'Добавить в библиотеку'}
                    disabled={busy}
                    onClick={(event) => {
                        event.stopPropagation();
                        void toggleLike(track);
                    }}
                >
                    <Icon name={liked ? 'heartFilled' : 'heart'} size={17} />
                </button>
                <button
                    type="button"
                    className="icon-button"
                    title="Добавить в очередь"
                    aria-label="Добавить в очередь"
                    onClick={(event) => {
                        event.stopPropagation();
                        addToQueue(track);
                    }}
                >
                    <Icon name="queueAdd" size={17} />
                </button>
            </div>
        </div>
    );
}
