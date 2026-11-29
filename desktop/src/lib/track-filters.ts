import type { Track } from '../../shared/types';

export type LanguageFilter = 'all' | 'ru' | 'en' | 'instrumental';
export type FamiliarityFilter = 'all' | 'familiar' | 'unknown';

// Track titles are not lyrics: these filters are deliberately labelled as estimates.
export function filterTracks(
    tracks: Track[],
    language: LanguageFilter,
    familiarity: FamiliarityFilter,
    known: Set<string>,
): Track[] {
    return tracks.filter((track) => {
        const text = `${track.title} ${track.artist}`;
        if (language === 'ru' && !/[а-яё]/i.test(text)) return false;
        if (language === 'en' && (!/[a-z]/i.test(text) || /[а-яё]/i.test(text))) return false;
        if (language === 'instrumental' && !/instrumental|инструментал|без слов/i.test(text)) return false;
        if (familiarity === 'familiar' && !known.has(track.key)) return false;
        if (familiarity === 'unknown' && known.has(track.key)) return false;
        return true;
    });
}
