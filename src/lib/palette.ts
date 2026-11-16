import { imageUrl } from './api';

export interface Palette {
    accent: [number, number, number];
    accent2: [number, number, number];
    dominant: [number, number, number];
}

const FALLBACK: Palette = {
    accent: [201, 112, 74],
    accent2: [214, 166, 90],
    dominant: [70, 39, 26],
};

const cache = new Map<string, Palette>();

interface Bucket {
    r: number;
    g: number;
    b: number;
    count: number;
    saturation: number;
    lightness: number;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const lightness = (max + min) / 2;
    if (max === min) {
        return [0, 0, lightness];
    }
    const delta = max - min;
    const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    let hue = 0;
    if (max === rn) {
        hue = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
    } else if (max === gn) {
        hue = ((bn - rn) / delta + 2) / 6;
    } else {
        hue = ((rn - gn) / delta + 4) / 6;
    }
    return [hue, saturation, lightness];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    if (s === 0) {
        const value = Math.round(l * 255);
        return [value, value, value];
    }
    const hue2rgb = (p: number, q: number, t: number): number => {
        let tt = t;
        if (tt < 0) tt += 1;
        if (tt > 1) tt -= 1;
        if (tt < 1 / 6) return p + (q - p) * 6 * tt;
        if (tt < 1 / 2) return q;
        if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
        Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
        Math.round(hue2rgb(p, q, h) * 255),
        Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    ];
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Не удалось загрузить обложку'));
        image.src = url;
    });
}

function analyze(image: HTMLImageElement): Palette {
    const size = 72;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
        return FALLBACK;
    }
    context.drawImage(image, 0, 0, size, size);
    const data = context.getImageData(0, 0, size, size).data;
    const buckets = new Map<number, Bucket>();

    for (let index = 0; index < data.length; index += 16) {
        const r = data[index] ?? 0;
        const g = data[index + 1] ?? 0;
        const b = data[index + 2] ?? 0;
        const alpha = data[index + 3] ?? 0;
        if (alpha < 200) continue;
        const [saturation, lightness] = rgbToHsl(r, g, b);
        if (saturation < 0.14 || lightness < 0.12 || lightness > 0.9) continue;
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        const bucket = buckets.get(key);
        if (bucket) {
            bucket.r += r;
            bucket.g += g;
            bucket.b += b;
            bucket.count += 1;
            bucket.saturation += saturation;
            bucket.lightness += lightness;
        } else {
            buckets.set(key, {
                r,
                g,
                b,
                count: 1,
                saturation,
                lightness,
            });
        }
    }

    const ranked = [...buckets.values()]
        .map((bucket) => {
            const r = bucket.r / bucket.count;
            const g = bucket.g / bucket.count;
            const b = bucket.b / bucket.count;
            const [, saturation, lightness] = rgbToHsl(r, g, b);
            const balance = 1 - Math.abs(lightness - 0.45) * 1.6;
            return {
                rgb: [r, g, b] as [number, number, number],
                score: bucket.count * (0.6 + saturation * 3.2) * Math.max(0.2, balance),
                hue: rgbToHsl(r, g, b)[0],
                saturation,
                lightness,
            };
        })
        .sort((a, b) => b.score - a.score);

    if (ranked.length === 0) {
        return FALLBACK;
    }

    const first = ranked[0]!;
    const second =
        ranked.find((item) => {
            const diff = Math.abs(item.hue - first.hue);
            return Math.min(diff, 1 - diff) > 0.1;
        }) ?? ranked[1] ?? first;

    const accentHsl = rgbToHsl(first.rgb[0], first.rgb[1], first.rgb[2]);
    const accent = hslToRgb(
        accentHsl[0],
        Math.min(0.95, Math.max(0.55, accentHsl[1])),
        Math.min(0.64, Math.max(0.48, accentHsl[2])),
    );
    const secondHsl = rgbToHsl(second.rgb[0], second.rgb[1], second.rgb[2]);
    const accent2 = hslToRgb(
        (accentHsl[0] + 0.08) % 1,
        Math.min(0.9, Math.max(0.5, secondHsl[1])),
        0.6,
    );

    return {
        accent,
        accent2,
        dominant: [
            Math.round(accent[0] * 0.35),
            Math.round(accent[1] * 0.35),
            Math.round(accent[2] * 0.35),
        ],
    };
}

export async function extractPalette(artworkUrl: string | undefined): Promise<Palette> {
    const proxied = imageUrl(artworkUrl);
    if (!proxied) {
        return FALLBACK;
    }
    const cached = cache.get(proxied);
    if (cached) {
        return cached;
    }
    try {
        const image = await loadImage(proxied);
        const palette = analyze(image);
        cache.set(proxied, palette);
        return palette;
    } catch {
        return FALLBACK;
    }
}

export function defaultPalette(): Palette {
    return FALLBACK;
}
