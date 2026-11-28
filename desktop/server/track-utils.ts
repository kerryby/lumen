import type { Track } from '../shared/types';
import { trackSchema } from './schemas';

export function normalizeTrack(input: Track): Track {
    return {
        ...input,
        key: `${input.provider}:${input.id}`,
        album: input.album?.trim() || undefined,
        quality: input.quality?.trim() || undefined,
    };
}

export function parseTrackRows(rows: Array<{ data: string }>): Track[] {
    const tracks: Track[] = [];
    for (const row of rows) {
        try {
            const parsed = trackSchema.safeParse(JSON.parse(row.data));
            if (parsed.success) {
                tracks.push(parsed.data);
            }
        } catch {
            // повреждённая запись не должна ломать весь список
        }
    }
    return tracks;
}
