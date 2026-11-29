import type { Settings } from './types';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: Record<string, number[]> = {
    flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bass: [8, 7, 5, 2, 0, -1, -1, 0, 1, 2],
    vocal: [-3, -2, 0, 2, 4, 5, 5, 3, 1, 0],
    rock: [5, 3, 1, -1, -2, 0, 2, 4, 5, 4],
    electronic: [6, 5, 3, 0, -1, 1, 3, 4, 4, 3],
    acoustic: [1, 2, 2, 1, 0, 1, 2, 3, 3, 2],
    custom: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export const EQ_PRESET_LABELS: Record<string, string> = {
    flat: 'Ровно',
    bass: 'Больше баса',
    vocal: 'Больше голоса',
    rock: 'Рок',
    electronic: 'Электроника',
    acoustic: 'Акустика',
    custom: 'Свои настройки',
};

export const DEFAULT_SETTINGS: Settings = {
    theme: 'graphite',
    customColor: '#c9704a',
    appearance: 'normal',
    crossfadeEnabled: true,
    crossfadeSec: 6,
    eqEnabled: false,
    eqPreset: 'flat',
    eqBands: [...EQ_PRESETS.flat],
    quality: 'best',
    playbackRate: 1,
    spatialDimension: 0,
    spatialIntensity: 1,
    spatialSpeed: 1,
    spatialReverb: 'off',
};
