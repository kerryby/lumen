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
    sample: [number, number, number];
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
        const [, saturation, lightness] = rgbToHsl(r, g, b);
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
                sample: [r, g, b],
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
                rgb: bucket.sample,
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

    // Не создаём новые оттенки через HSL: тема «Трек» должна использовать
    // только реальные цвета, найденные в обложке.
    const accent = first.rgb.map(Math.round) as [number, number, number];
    const accent2 = second.rgb.map(Math.round) as [number, number, number];
    return {
        accent,
        accent2,
        dominant: accent,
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
