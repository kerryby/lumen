import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSettingsStore } from '../store/settings';
import { Icon } from './Icon';

const MIN_SPEED = 0.25;
const MAX_SPEED = 2;
const SPEED_STEP = 0.05;
const SPEED_PRESETS = [0.75, 1, 1.25];

function seekStyle(value: number, min: number, max: number): CSSProperties {
    const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
    return { '--seek': `${Math.min(100, Math.max(0, percent))}%` } as CSSProperties;
}

export function formatPlaybackRate(rate: number): string {
    const rounded = Math.round(rate * 100) / 100;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, '')}×`;
}

export function PlaybackPanel({ onClose }: { onClose: () => void }) {
    const settings = useSettingsStore((state) => state.settings);
    const update = useSettingsStore((state) => state.update);
    const [draftRate, setDraftRate] = useState(settings.playbackRate);

    useEffect(() => {
        setDraftRate(settings.playbackRate);
    }, [settings.playbackRate]);

    const speedDirty = Math.abs(draftRate - settings.playbackRate) > 0.001;

    return (
        <>
            <button
                type="button"
                className="panel-scrim"
                aria-label="Закрыть настройки скорости и объёма"
                onClick={onClose}
            />
            <section className="panel playback-panel" aria-label="Скорость и объём">
                <header className="panel-header">
                    <div>
                        <h2>Скорость и объём</h2>
                    </div>
                    <button
                        type="button"
                        className="icon-button"
                        title="Закрыть"
                        aria-label="Закрыть"
                        onClick={onClose}
                    >
                        <Icon name="close" size={17} />
                    </button>
                </header>

                <div className="playback-row">
                    <div className="playback-head">
                        <span className="setting-label">Скорость</span>
                        <span className="playback-value">{formatPlaybackRate(settings.playbackRate)}</span>
                    </div>
                    <div className="preset-row">
                        {SPEED_PRESETS.map((rate) => (
                            <button
                                key={rate}
                                type="button"
                                className={`preset-chip ${Math.abs(settings.playbackRate - rate) < 0.001 ? 'is-active' : ''}`}
                                onClick={() => update({ playbackRate: rate })}
                            >
                                {formatPlaybackRate(rate)}
                            </button>
                        ))}
                    </div>
                    <div className="playback-subrow">
                        <div className="playback-subhead">
                            <span>Своя скорость</span>
                            <span className="playback-subvalue">{formatPlaybackRate(draftRate)}</span>
                        </div>
                        <input
                            type="range"
                            className="range"
                            min={MIN_SPEED}
                            max={MAX_SPEED}
                            step={SPEED_STEP}
                            value={draftRate}
                            style={seekStyle(draftRate, MIN_SPEED, MAX_SPEED)}
                            aria-label="Своя скорость воспроизведения"
                            onChange={(event) => setDraftRate(Number(event.target.value))}
                        />
                        <div className="playback-scale">
                            <span>0.25×</span>
                            <span>2×</span>
                        </div>
                    </div>
                    <div className="playback-apply">
                        <button
                            type="button"
                            className="button button-accent button-small"
                            disabled={!speedDirty}
                            onClick={() => update({ playbackRate: draftRate })}
                        >
                            Применить
                        </button>
                    </div>
                </div>

                <footer className="panel-footer">
                    <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                            update({
                                playbackRate: 1,
                            })
                        }
                    >
                        Сбросить
                    </button>
                    <span className="panel-note">Скорость действует на все треки подряд</span>
                </footer>
            </section>
        </>
    );
}
