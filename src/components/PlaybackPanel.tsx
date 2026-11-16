import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { SpatialReverb } from '../../shared/types';
import { useSettingsStore } from '../store/settings';
import { Icon } from './Icon';

const MIN_SPEED = 0.25;
const MAX_SPEED = 2;
const SPEED_STEP = 0.05;
const SPEED_PRESETS = [0.75, 1, 1.25];

const MIN_DIMENSION = 0;
const MAX_DIMENSION = 16;

const REVERB_OPTIONS: Array<{ id: SpatialReverb; label: string; hint: string }> = [
    { id: 'off', label: 'Выкл', hint: 'без комнаты' },
    { id: 'headphones', label: 'Наушники', hint: 'лёгкий отклик' },
    { id: 'room', label: 'Колонки', hint: 'небольшая комната' },
    { id: 'hall', label: 'Зал', hint: 'большое пространство' },
];

function seekStyle(value: number, min: number, max: number): CSSProperties {
    const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
    return { '--seek': `${Math.min(100, Math.max(0, percent))}%` } as CSSProperties;
}

export function formatPlaybackRate(rate: number): string {
    const rounded = Math.round(rate * 100) / 100;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, '')}×`;
}

function formatDimension(value: number): string {
    return value > 0 ? `${value}D` : 'Выкл';
}

export function PlaybackPanel({ onClose }: { onClose: () => void }) {
    const settings = useSettingsStore((state) => state.settings);
    const update = useSettingsStore((state) => state.update);
    const [draftRate, setDraftRate] = useState(settings.playbackRate);

    useEffect(() => {
        setDraftRate(settings.playbackRate);
    }, [settings.playbackRate]);

    const rotationEnabled = settings.spatialDimension > 0;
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
                        <span>темп 0.25×–2× · 3D-звук как в Dotify</span>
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
                        <span className="setting-hint">
                            Тон меняется вместе со скоростью — как в Dotify.
                        </span>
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

                <div className="playback-row">
                    <div className="playback-head">
                        <span className="setting-label">3D-звук</span>
                        <span className="playback-value">
                            {formatDimension(settings.spatialDimension)}
                        </span>
                    </div>
                    <div className="playback-subrow">
                        <div className="playback-subhead">
                            <span>Пространство</span>
                            <span className="playback-subvalue">
                                {formatDimension(settings.spatialDimension)}
                            </span>
                        </div>
                        <input
                            type="range"
                            className="range"
                            min={MIN_DIMENSION}
                            max={MAX_DIMENSION}
                            step={1}
                            value={settings.spatialDimension}
                            style={seekStyle(
                                settings.spatialDimension,
                                MIN_DIMENSION,
                                MAX_DIMENSION,
                            )}
                            aria-label="Пространство 3D-звука"
                            onChange={(event) =>
                                update({ spatialDimension: Number(event.target.value) })
                            }
                        />
                        <div className="playback-scale">
                            <span>Выкл</span>
                            <span>16D</span>
                        </div>
                    </div>
                    <div className="playback-subrow">
                        <div className="playback-subhead">
                            <span>Интенсивность</span>
                            <span className="playback-subvalue">
                                {Math.round(settings.spatialIntensity * 100)}%
                            </span>
                        </div>
                        <input
                            type="range"
                            className="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={settings.spatialIntensity}
                            disabled={!rotationEnabled}
                            style={seekStyle(settings.spatialIntensity, 0, 1)}
                            aria-label="Интенсивность вращения"
                            onChange={(event) =>
                                update({ spatialIntensity: Number(event.target.value) })
                            }
                        />
                    </div>
                    <div className="playback-subrow">
                        <div className="playback-subhead">
                            <span>Скорость вращения</span>
                            <span className="playback-subvalue">
                                {settings.spatialSpeed.toFixed(1)}×
                            </span>
                        </div>
                        <input
                            type="range"
                            className="range"
                            min={0}
                            max={2}
                            step={0.1}
                            value={settings.spatialSpeed}
                            disabled={!rotationEnabled}
                            style={seekStyle(settings.spatialSpeed, 0, 2)}
                            aria-label="Скорость вращения 3D-звука"
                            onChange={(event) =>
                                update({ spatialSpeed: Number(event.target.value) })
                            }
                        />
                    </div>
                    <div className="playback-subrow">
                        <div className="playback-subhead">
                            <span>Объем</span>
                            <span className="playback-subvalue">
                                {REVERB_OPTIONS.find((option) => option.id === settings.spatialReverb)
                                    ?.label ?? 'Выкл'}
                            </span>
                        </div>
                        <div className="spatial-grid">
                            {REVERB_OPTIONS.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    className={`spatial-option ${settings.spatialReverb === option.id ? 'is-active' : ''}`}
                                    onClick={() => update({ spatialReverb: option.id })}
                                >
                                    <span className="spatial-option-label">{option.label}</span>
                                    <span className="spatial-option-hint">{option.hint}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                    <span className="setting-hint">
                        Пространство вращает звук вокруг головы, объём добавляет комнату.
                        Лучше всего слышно в наушниках.
                    </span>
                </div>

                <footer className="panel-footer">
                    <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                            update({
                                playbackRate: 1,
                                spatialDimension: 0,
                                spatialIntensity: 1,
                                spatialSpeed: 1,
                                spatialReverb: 'off',
                            })
                        }
                    >
                        Сбросить
                    </button>
                    <span className="panel-note">Действует на все треки подряд</span>
                </footer>
            </section>
        </>
    );
}
