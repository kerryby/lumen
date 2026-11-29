import type { ThemeId } from '../../shared/types';

export interface ThemeDefinition {
    id: ThemeId;
    name: string;
    short: string;
    accent: [number, number, number];
    accent2: [number, number, number];
    bg0: string;
    bg1: string;
    light: boolean;
}

export const THEMES: ThemeDefinition[] = [
    {
        id: 'graphite',
        short: 'Тёмная',
        name: 'Тёмная',
        accent: [201, 112, 74],
        accent2: [214, 166, 90],
        bg0: '#14120f',
        bg1: '#191612',
        light: false,
    },
    {
        id: 'day',
        short: 'Светлая',
        name: 'Светлая',
        accent: [169, 79, 44],
        accent2: [176, 125, 58],
        bg0: '#f4f1ea',
        bg1: '#ece7dd',
        light: true,
    },
    {
        id: 'paper',
        short: 'Бумага',
        name: 'Бумага',
        accent: [138, 91, 43],
        accent2: [95, 107, 63],
        bg0: '#e4d8c1',
        bg1: '#dacdb4',
        light: true,
    },
    {
        id: 'auto',
        short: 'Трек',
        name: 'Под цвет трека',
        accent: [201, 112, 74],
        accent2: [214, 166, 90],
        bg0: '#14120f',
        bg1: '#191612',
        light: false,
    },
    {
        id: 'custom',
        short: 'Своя',
        name: 'Своя тема',
        accent: [201, 112, 74],
        accent2: [214, 166, 90],
        bg0: '#14120f',
        bg1: '#191612',
        light: false,
    },
];

const themeMap = new Map(THEMES.map((theme) => [theme.id, theme]));
const graphite = themeMap.get('graphite') ?? THEMES[0]!;

function css(rgb: [number, number, number]): string {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

export function applyAccent(accent: [number, number, number], accent2: [number, number, number]): void {
    const root = document.documentElement.style;
    root.setProperty('--accent', css(accent));
    root.setProperty('--accent-rgb', accent.join(', '));
    root.setProperty('--accent-2', css(accent2));
    root.setProperty('--accent-2-rgb', accent2.join(', '));
}

export function applyTheme(themeId: ThemeId): void {
    const theme = themeMap.get(themeId) ?? graphite;
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.style.setProperty('--bg-0', theme.bg0);
    root.style.setProperty('--bg-1', theme.bg1);
    applyAccent(theme.accent, theme.accent2);
}

// Тема «под цвет трека»: фон — сильно затемнённый акцент обложки.
export function applyAutoBackdrop(accent: [number, number, number]): void {
    const root = document.documentElement.style;
    const shade = (factor: number): string =>
        `rgb(${accent.map((channel) => Math.round(channel * factor)).join(', ')})`;
    root.setProperty('--bg-0', shade(0.14));
    root.setProperty('--bg-1', shade(0.2));
}

export function themeSwatch(theme: ThemeDefinition): string {
    return `linear-gradient(140deg, ${theme.bg1} 46%, ${css(theme.accent)})`;
}

export function themeById(themeId: ThemeId): ThemeDefinition {
    return themeMap.get(themeId) ?? graphite;
}
