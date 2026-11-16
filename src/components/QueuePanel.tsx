import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/player';
import { Artwork } from './Artwork';
import { EqualizerBars } from './EqualizerBars';
import { Icon } from './Icon';

export function QueuePanel({ onClose }: { onClose: () => void }) {
    const queue = usePlayerStore((state) => state.queue);
    const index = usePlayerStore((state) => state.index);
    const isPlaying = usePlayerStore((state) => state.isPlaying);
    const playIndex = usePlayerStore((state) => state.playIndex);
    const removeFromQueue = usePlayerStore((state) => state.removeFromQueue);
    const clearQueue = usePlayerStore((state) => state.clearQueue);

    return (
        <>
            <button
                type="button"
                className="panel-scrim"
                aria-label="Закрыть очередь"
                onClick={onClose}
            />
            <section className="panel queue-panel" aria-label="Очередь воспроизведения">
                <header className="panel-header">
                    <div>
                        <h2>Очередь</h2>
                        <span>{queue.length} треков</span>
                    </div>
                    <div className="panel-header-actions">
                        {queue.length > 0 ? (
                            <button type="button" className="text-button" onClick={clearQueue}>
                                Очистить
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="icon-button"
                            title="Закрыть"
                            aria-label="Закрыть очередь"
                            onClick={onClose}
                        >
                            <Icon name="close" size={17} />
                        </button>
                    </div>
                </header>
                <div className="queue-list">
                    {queue.length === 0 ? (
                        <div className="queue-empty">
                            <Icon name="queue" size={26} />
                            <p>Очередь пуста. Запустите трек или добавьте его из поиска.</p>
                        </div>
                    ) : (
                        queue.map((track, trackIndex) => {
                            const active = trackIndex === index;
                            return (
                                <div
                                    key={`${track.key}-${trackIndex}`}
                                    className={`queue-item ${active ? 'is-current' : ''}`}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => void playIndex(trackIndex)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            void playIndex(trackIndex);
                                        }
                                    }}
                                >
                                    <span className="queue-index">
                                        {active && isPlaying ? (
                                            <EqualizerBars />
                                        ) : (
                                            trackIndex + 1
                                        )}
                                    </span>
                                    <Artwork
                                        url={track.artworkUrl}
                                        provider={track.provider}
                                        alt={track.title}
                                        rounded="sm"
                                        className="queue-art"
                                    />
                                    <div className="queue-info">
                                        <div className="queue-title" title={track.title}>
                                            {track.title}
                                        </div>
                                        <div className="queue-artist" title={track.artist}>
                                            {track.artist}
                                        </div>
                                    </div>
                                    <span className="queue-duration">
                                        {formatDuration(track.durationMs)}
                                    </span>
                                    {active ? null : (
                                        <button
                                            type="button"
                                            className="icon-button queue-remove"
                                            title="Убрать из очереди"
                                            aria-label="Убрать из очереди"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                removeFromQueue(trackIndex);
                                            }}
                                        >
                                            <Icon name="close" size={15} />
                                        </button>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            </section>
        </>
    );
}
