import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { formatTime } from '../lib/format';
import { useIsLiked, useLibraryStore } from '../store/library';
import { usePlayerStore } from '../store/player';
import { useSettingsStore } from '../store/settings';
import { Artwork } from './Artwork';
import { EqualizerBars } from './EqualizerBars';
import { EqPanel } from './EqPanel';
import { Icon } from './Icon';
import { PlaybackPanel, formatPlaybackRate } from './PlaybackPanel';
import { ProviderBadge } from './ProviderBadge';
import { QueuePanel } from './QueuePanel';

type Panel = 'queue' | 'eq' | 'playback' | null;

export function PlayerBar() {
    const track = usePlayerStore((state) => state.currentTrack);
    const queue = usePlayerStore((state) => state.queue);
    const isPlaying = usePlayerStore((state) => state.isPlaying);
    const currentTime = usePlayerStore((state) => state.currentTime);
    const duration = usePlayerStore((state) => state.duration);
    const volume = usePlayerStore((state) => state.volume);
    const muted = usePlayerStore((state) => state.muted);
    const shuffle = usePlayerStore((state) => state.shuffle);
    const repeat = usePlayerStore((state) => state.repeat);
    const buffering = usePlayerStore((state) => state.buffering);
    const fading = usePlayerStore((state) => state.fading);
    const toggle = usePlayerStore((state) => state.toggle);
    const next = usePlayerStore((state) => state.next);
    const previous = usePlayerStore((state) => state.previous);
    const seek = usePlayerStore((state) => state.seek);
    const setVolume = usePlayerStore((state) => state.setVolume);
    const toggleMute = usePlayerStore((state) => state.toggleMute);
    const cycleRepeat = usePlayerStore((state) => state.cycleRepeat);
    const toggleShuffle = usePlayerStore((state) => state.toggleShuffle);
    const liked = useIsLiked(track?.key);
    const toggleLike = useLibraryStore((state) => state.toggle);
    const settings = useSettingsStore((state) => state.settings);
    const [panel, setPanel] = useState<Panel>(null);

    useEffect(() => {
        if (!panel) return undefined;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') {
                setPanel(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [panel]);

    const durationSafe = duration > 0 ? duration : (track?.durationMs ?? 0) / 1000;
    const percent = durationSafe > 0 ? Math.min(100, (currentTime / durationSafe) * 100) : 0;
    const seekStyle = { '--seek': `${percent}%` } as CSSProperties;
    const volumeStyle = { '--volume': `${(muted ? 0 : volume) * 100}%` } as CSSProperties;
    const repeatActive = repeat !== 'off';
    const playbackActive =
        Math.abs(settings.playbackRate - 1) > 0.001 ||
        settings.spatialDimension > 0 ||
        settings.spatialReverb !== 'off';
    const playbackBadge = [
        Math.abs(settings.playbackRate - 1) > 0.001
            ? formatPlaybackRate(settings.playbackRate)
            : null,
        settings.spatialDimension > 0 ? `${settings.spatialDimension}D` : null,
        settings.spatialReverb !== 'off' ? 'объём' : null,
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <footer className="playerbar">
            {panel === 'queue' ? <QueuePanel onClose={() => setPanel(null)} /> : null}
            {panel === 'eq' ? <EqPanel onClose={() => setPanel(null)} /> : null}
            {panel === 'playback' ? <PlaybackPanel onClose={() => setPanel(null)} /> : null}

            <div className="playerbar-inner">
                <div className="player-track">
                    <Artwork
                        url={track?.artworkUrl}
                        provider={track?.provider}
                        alt={track?.title ?? ''}
                        rounded="md"
                        className="player-art"
                    />
                    <div className="player-track-info">
                        <div className="player-title" title={track?.title}>
                            {track?.title ?? 'Ничего не играет'}
                        </div>
                        <div className="player-artist" title={track?.artist}>
                            {track?.artist ?? 'Выберите трек в поиске или библиотеке'}
                        </div>
                        {track ? (
                            <div className="player-meta">
                                <ProviderBadge provider={track.provider} compact />
                                {track.quality ? <span>{track.quality}</span> : null}
                            </div>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        className={`icon-button ${liked ? 'is-liked' : ''}`}
                        title={liked ? 'Убрать из библиотеки' : 'Добавить в библиотеку'}
                        aria-label={liked ? 'Убрать из библиотеки' : 'Добавить в библиотеку'}
                        disabled={!track}
                        onClick={() => {
                            if (track) void toggleLike(track);
                        }}
                    >
                        <Icon name={liked ? 'heartFilled' : 'heart'} size={18} />
                    </button>
                </div>

                <div className="player-center">
                    <div className="player-controls">
                        <button
                            type="button"
                            className={`icon-button ${shuffle ? 'is-active' : ''}`}
                            title="Перемешать"
                            aria-label="Перемешать"
                            disabled={!track}
                            onClick={toggleShuffle}
                        >
                            <Icon name="shuffle" size={17} />
                        </button>
                        <button
                            type="button"
                            className="icon-button"
                            title="Предыдущий"
                            aria-label="Предыдущий трек"
                            disabled={!track}
                            onClick={previous}
                        >
                            <Icon name="prev" size={19} />
                        </button>
                        <button
                            type="button"
                            className="play-button"
                            title={isPlaying ? 'Пауза' : 'Играть'}
                            aria-label={isPlaying ? 'Пауза' : 'Играть'}
                            disabled={!track}
                            onClick={toggle}
                        >
                            {buffering ? (
                                <span className="play-spinner" />
                            ) : (
                                <Icon name={isPlaying ? 'pause' : 'play'} size={21} />
                            )}
                        </button>
                        <button
                            type="button"
                            className="icon-button"
                            title="Следующий"
                            aria-label="Следующий трек"
                            disabled={!track}
                            onClick={() => void next()}
                        >
                            <Icon name="next" size={19} />
                        </button>
                        <button
                            type="button"
                            className={`icon-button ${repeatActive ? 'is-active' : ''}`}
                            title={
                                repeat === 'one'
                                    ? 'Повтор трека'
                                    : repeat === 'all'
                                      ? 'Повтор очереди'
                                      : 'Повтор выключен'
                            }
                            aria-label="Режим повтора"
                            disabled={!track}
                            onClick={cycleRepeat}
                        >
                            <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={17} />
                        </button>
                    </div>
                    <div className="player-progress">
                        <span>{formatTime(currentTime)}</span>
                        <input
                            type="range"
                            className="range seek-range"
                            min={0}
                            max={Math.max(durationSafe, 0.1)}
                            step={0.1}
                            value={Math.min(currentTime, durationSafe || 0.1)}
                            style={seekStyle}
                            aria-label="Позиция трека"
                            disabled={!track}
                            onChange={(event) => seek(Number(event.target.value))}
                        />
                        <span>{formatTime(durationSafe)}</span>
                    </div>
                </div>

                <div className="player-right">
                    {fading ? (
                        <span className="fade-badge">
                            <EqualizerBars />
                            переход
                        </span>
                    ) : settings.crossfadeEnabled ? (
                        <span className="crossfade-badge" title="Плавный переход между треками">
                            микс {settings.crossfadeSec} с
                        </span>
                    ) : null}
                    {playbackActive && playbackBadge ? (
                        <span className="playback-badge" title="Скорость и объём звука">
                            {playbackBadge}
                        </span>
                    ) : null}
                    <button
                        type="button"
                        className={`icon-button ${settings.eqEnabled ? 'is-active' : ''} ${panel === 'eq' ? 'is-open' : ''}`}
                        title="Эквалайзер"
                        aria-label="Эквалайзер"
                        onClick={() => setPanel((current) => (current === 'eq' ? null : 'eq'))}
                    >
                        <Icon name="equalizer" size={18} />
                    </button>
                    <button
                        type="button"
                        className={`icon-button ${playbackActive ? 'is-active' : ''} ${panel === 'playback' ? 'is-open' : ''}`}
                        title="Скорость и объём"
                        aria-label="Скорость и объём"
                        onClick={() =>
                            setPanel((current) => (current === 'playback' ? null : 'playback'))
                        }
                    >
                        <Icon name="speed" size={18} />
                    </button>
                    <button
                        type="button"
                        className={`icon-button ${panel === 'queue' ? 'is-open' : ''}`}
                        title="Очередь"
                        aria-label="Очередь"
                        onClick={() => setPanel((current) => (current === 'queue' ? null : 'queue'))}
                    >
                        <Icon name="queue" size={18} />
                        {queue.length > 0 ? <span className="button-badge">{queue.length}</span> : null}
                    </button>
                    <div className="volume-control">
                        <button
                            type="button"
                            className="icon-button"
                            title={muted ? 'Включить звук' : 'Выключить звук'}
                            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                            onClick={toggleMute}
                        >
                            <Icon name={muted || volume === 0 ? 'volumeX' : 'volume'} size={18} />
                        </button>
                        <input
                            type="range"
                            className="range volume-range"
                            min={0}
                            max={1}
                            step={0.01}
                            value={muted ? 0 : volume}
                            style={volumeStyle}
                            aria-label="Громкость"
                            onChange={(event) => setVolume(Number(event.target.value))}
                        />
                    </div>
                </div>
            </div>
        </footer>
    );
}
