import type { CSSProperties } from 'react';
import { EQ_FREQUENCIES, EQ_PRESET_LABELS, EQ_PRESETS } from '../../shared/defaults';
import { useSettingsStore } from '../store/settings';
import { Icon } from './Icon';
import { Switch } from './Switch';

const MIN_GAIN = -12;
const MAX_GAIN = 12;

function formatFrequency(frequency: number): string {
    return frequency >= 1000 ? `${frequency / 1000}к` : String(frequency);
}

function formatGain(value: number): string {
    return `${value > 0 ? '+' : ''}${value}`;
}

export function EqPanel({ onClose }: { onClose: () => void }) {
    const settings = useSettingsStore((state) => state.settings);
    const update = useSettingsStore((state) => state.update);

    const applyPreset = (preset: string): void => {
        const bands = EQ_PRESETS[preset];
        if (!bands) return;
        update({ eqPreset: preset, eqBands: [...bands] });
    };

    const changeBand = (index: number, value: number): void => {
        const bands = [...settings.eqBands];
        bands[index] = value;
        update({ eqBands: bands, eqPreset: 'custom' });
    };

    return (
        <>
            <button
                type="button"
                className="panel-scrim"
                aria-label="Закрыть эквалайзер"
                onClick={onClose}
            />
            <section className="panel eq-panel" aria-label="Эквалайзер">
                <header className="panel-header">
                    <div>
                        <h2>Эквалайзер</h2>
                        <span>10 полос · от 31 Гц до 16 кГц</span>
                    </div>
                    <div className="panel-header-actions">
                        <div className="toggle-row compact">
                            <span>{settings.eqEnabled ? 'Вкл' : 'Выкл'}</span>
                            <Switch
                                checked={settings.eqEnabled}
                                label="Включить эквалайзер"
                                onChange={(enabled) => update({ eqEnabled: enabled })}
                            />
                        </div>
                        <button
                            type="button"
                            className="icon-button"
                            title="Закрыть"
                            aria-label="Закрыть эквалайзер"
                            onClick={onClose}
                        >
                            <Icon name="close" size={17} />
                        </button>
                    </div>
                </header>

                <div className="preset-row">
                    {Object.keys(EQ_PRESETS).map((preset) => (
                        <button
                            key={preset}
                            type="button"
                            className={`preset-chip ${settings.eqPreset === preset ? 'is-active' : ''}`}
                            onClick={() => applyPreset(preset)}
                        >
                            {EQ_PRESET_LABELS[preset] ?? preset}
                        </button>
                    ))}
                </div>

                <div className={`eq-bands ${settings.eqEnabled ? '' : 'is-disabled'}`}>
                    {settings.eqBands.map((gain, index) => (
                        <div className="eq-band" key={EQ_FREQUENCIES[index]}>
                            <span className="eq-gain">{formatGain(gain)}</span>
                            <input
                                type="range"
                                className="eq-slider"
                                min={MIN_GAIN}
                                max={MAX_GAIN}
                                step={1}
                                value={gain}
                                aria-label={`Полоса ${formatFrequency(EQ_FREQUENCIES[index] ?? 0)} герц`}
                                disabled={!settings.eqEnabled}
                                onChange={(event) => changeBand(index, Number(event.target.value))}
                            />
                            <span className="eq-frequency">
                                {formatFrequency(EQ_FREQUENCIES[index] ?? 0)}
                            </span>
                        </div>
                    ))}
                </div>

                <div className={`crossfade-row ${settings.crossfadeEnabled ? '' : 'is-off'}`}>
                    <div className="crossfade-title">
                        <div>
                            <span className="setting-label">Плавный переход</span>
                            <span className="setting-hint">
                                {settings.crossfadeEnabled
                                    ? `${settings.crossfadeSec} с на перекрёстное затухание`
                                    : 'Треки сменяются встык'}
                            </span>
                        </div>
                        <Switch
                            checked={settings.crossfadeEnabled}
                            label="Включить плавный переход"
                            onChange={(enabled) => update({ crossfadeEnabled: enabled })}
                        />
                    </div>
                    <input
                        type="range"
                        className="range"
                        min={1}
                        max={20}
                        step={1}
                        value={settings.crossfadeSec}
                        aria-label="Длительность перехода"
                        disabled={!settings.crossfadeEnabled}
                        style={{ '--seek': `${((settings.crossfadeSec - 1) / 19) * 100}%` } as CSSProperties}
                        onChange={(event) => update({ crossfadeSec: Number(event.target.value) })}
                    />
                </div>

                <footer className="panel-footer">
                    <button
                        type="button"
                        className="text-button"
                        onClick={() => applyPreset('flat')}
                    >
                        Сбросить полосы
                    </button>
                    <span className="panel-note">Настройки применяются сразу</span>
                </footer>
            </section>
        </>
    );
}
