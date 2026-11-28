import type { Track } from '../../shared/types';
import { formatDuration } from '../lib/format';
import { useIsLiked, useLibraryStore } from '../store/library';
import { usePlayerStore } from '../store/player';
import { Artwork } from './Artwork';
import { EqualizerBars } from './EqualizerBars';
import { Icon } from './Icon';
import { ProviderBadge } from './ProviderBadge';

interface TrackCardProps {
    track: Track;
    queue: Track[];
}

export function TrackCard({ track, queue }: TrackCardProps) {
    const currentKey = usePlayerStore((state) => state.currentTrack?.key);
    const isPlaying = usePlayerStore((state) => state.isPlaying);
    const playFromList = usePlayerStore((state) => state.playFromList);
    const liked = useIsLiked(track.key);
    const busy = useLibraryStore((state) => state.busy.has(track.key));
    const toggleLike = useLibraryStore((state) => state.toggle);
    const isCurrent = currentKey === track.key;

    return (
        <article
            className={`track-card ${isCurrent ? 'is-current' : ''}`}
            onClick={() => void playFromList(queue, track)}
        >
            <div className="track-card-art">
                <Artwork
                    url={track.artworkUrl}
                    provider={track.provider}
                    alt={track.title}
                    rounded="lg"
                    className="track-card-image"
                />
                <button
                    type="button"
                    className={`track-card-play ${isCurrent && isPlaying ? 'is-active' : ''}`}
                    aria-label={isCurrent && isPlaying ? 'Пауза' : 'Играть'}
                    onClick={(event) => {
                        event.stopPropagation();
                        if (isCurrent) {
                            usePlayerStore.getState().toggle();
                        } else {
                            void playFromList(queue, track);
                        }
                    }}
                >
                    {isCurrent && isPlaying ? (
                        <EqualizerBars />
                    ) : (
                        <Icon name="play" size={20} />
                    )}
                </button>
                <button
                    type="button"
                    className={`icon-button track-card-like ${liked ? 'is-liked' : ''}`}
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
                <span className="track-card-duration">{formatDuration(track.durationMs)}</span>
            </div>
            <div className="track-card-info">
                <div className="track-card-title" title={track.title}>
                    {track.title}
                </div>
                <div className="track-card-artist" title={track.artist}>
                    {track.artist}
                </div>
                <div className="track-card-meta">
                    <ProviderBadge provider={track.provider} compact />
                    {track.preview ? <span className="preview-chip">превью</span> : null}
                </div>
            </div>
        </article>
    );
}
