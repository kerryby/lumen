import type { ProviderId, SearchResponse } from '../../shared/types';
import { filterTracks, type FamiliarityFilter, type LanguageFilter } from '../lib/track-filters';
import { PROVIDER_LABELS } from '../../shared/types';
import { plural } from '../lib/format';
import { shuffleCopy } from '../lib/shuffle';
import { useLibraryStore } from '../store/library';
import { usePlayerStore } from '../store/player';
import { Artwork } from '../components/Artwork';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { ProviderBadge } from '../components/ProviderBadge';
import { SkeletonRows } from '../components/Skeleton';
import { TrackRow } from '../components/TrackRow';

interface SearchViewProps {
    query: string;
    providers: ProviderId[];
    result: SearchResponse | null;
    loading: boolean;
    error: string | null;
    onSuggestion: (query: string) => void;
    onRetry: () => void;
    language: LanguageFilter;
    familiarity: FamiliarityFilter;
    onLanguageChange: (value: LanguageFilter) => void;
    onFamiliarityChange: (value: FamiliarityFilter) => void;
}

const SUGGESTIONS = ['Molchat Doma', 'Tame Impala', 'Кино', 'Billie Eilish', 'Lo-fi', 'Fred again..'];

export function SearchView({
    query,
    providers,
    result,
    loading,
    error,
    onSuggestion,
    onRetry,
    language,
    familiarity,
    onLanguageChange,
    onFamiliarityChange,
}: SearchViewProps) {
    const playFromList = usePlayerStore((state) => state.playFromList);
    const library = useLibraryStore((state) => state.tracks);
    const shelf = library.filter((track) => providers.includes(track.provider)).slice(0, 6);
    const today = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(
        new Date(),
    );
    const trimmed = query.trim();
    const filteredTracks = result ? filterTracks(result.tracks.filter((track) => providers.includes(track.provider)), language, familiarity, new Set(library.map((track) => track.key))) : [];
    const total = filteredTracks.length;
    const errors = result ? Object.entries(result.errors).filter(([provider]) => providers.includes(provider as ProviderId)) : [];
    const unavailable = providers.filter(
        (id) =>
            !result?.tracks.some((track) => track.provider === id) &&
            !result?.errors[id],
    );

    if (!trimmed) {
        return (
            <div className="view search-view shelf-view">
                <header className="shelf-header">
                    <span className="shelf-date">Сегодня, {today}</span>
                    <h1>Полка</h1>
                    <p className="shelf-lead">
                        Четыре источника в одном поиске: YouTube Music, SoundCloud, Spotify
                        и Яндекс.Музыка.
                    </p>
                </header>

                {shelf.length > 0 ? (
                    <section className="shelf">
                        <div className="shelf-row-head">
                            <h2>С полки</h2>
                            <span>{library.length} в библиотеке</span>
                        </div>
                        <div className="shelf-grid">
                            {shelf.map((track) => (
                                <button
                                    key={track.key}
                                    type="button"
                                    className="shelf-item"
                                    title={`${track.artist} — ${track.title}`}
                                    onClick={() => void playFromList(shelf, track)}
                                >
                                    <Artwork
                                        url={track.artworkUrl}
                                        provider={track.provider}
                                        alt={track.title}
                                        rounded="sm"
                                        className="shelf-art"
                                    />
                                    <span className="shelf-item-title">{track.title}</span>
                                    <span className="shelf-item-artist">{track.artist}</span>
                                </button>
                            ))}
                        </div>
                    </section>
                ) : (
                    <p className="shelf-empty">
                        Полка пока пуста: сердечко рядом с треком добавит его сюда.
                    </p>
                )}

                <section className="find">
                    <div className="shelf-row-head">
                        <h2>С чего начать</h2>
                        <span>быстрый поиск</span>
                    </div>
                    <div className="find-list">
                        {SUGGESTIONS.map((suggestion) => (
                            <button
                                key={suggestion}
                                type="button"
                                className="find-row"
                                onClick={() => onSuggestion(suggestion)}
                            >
                                <span className="find-row-title">{suggestion}</span>
                                <span className="find-row-hint">найти</span>
                            </button>
                        ))}
                    </div>
                </section>

                <p className="shelf-shortcut">
                    <Icon name="search" size={14} />
                    Начните печатать — или нажмите <kbd>/</kbd> и <kbd>Ctrl K</kbd>
                </p>
            </div>
        );
    }

    if (trimmed.length < 2) {
        return (
            <div className="view search-view">
                <EmptyState
                    icon="search"
                    title="Ещё пара символов"
                    description="Введите хотя бы два символа, чтобы начать поиск."
                />
            </div>
        );
    }

    return (
        <div className="view search-view">
            <header className="view-header">
                <div>
                    <h1>Результаты</h1>
                    <p>
                        {loading && !result
                            ? 'Ищем по выбранным источникам…'
                            : `${total} ${plural(total, 'трек', 'трека', 'треков')} · ${result?.tookMs ?? 0} мс`}
                    </p>
                </div>
                <div className="view-header-actions">
                    {loading ? (
                        <span className="searching-badge">
                            <span className="spinner" />
                            Ищем
                        </span>
                    ) : null}
                    <button type="button" className="button button-ghost button-small" onClick={onRetry}>
                        <Icon name="refresh" size={15} />
                        Обновить
                    </button>
                </div>
            </header>

            <p className="settings-note">Язык определяется приблизительно по названию, знакомые — по библиотеке.</p>
            <div className="track-filters">
                <label>Язык
                    <select value={language} onChange={(event) => onLanguageChange(event.target.value as LanguageFilter)}>
                        <option value="all">Любой</option>
                        <option value="ru">Русский (приблизительно)</option>
                        <option value="en">Английский</option>
                        <option value="instrumental">Без слов</option>
                    </select>
                </label>
                <label>Узнаваемость
                    <select value={familiarity} onChange={(event) => onFamiliarityChange(event.target.value as FamiliarityFilter)}>
                        <option value="all">Любая</option>
                        <option value="familiar">Знакомые</option>
                        <option value="unknown">Незнакомые</option>
                    </select>
                </label>
            </div>

            {error ? (
                <div className="inline-error" role="alert">
                    <Icon name="close" size={16} />
                    <span>{error}</span>
                    <button type="button" className="text-button" onClick={onRetry}>
                        Повторить
                    </button>
                </div>
            ) : null}

            {errors.length > 0 ? (
                <div className="search-warnings">
                    {errors.map(([provider, message]) => (
                        <div className="search-warning" key={provider}>
                            <ProviderBadge provider={provider as ProviderId} compact />
                            <span>{message}</span>
                        </div>
                    ))}
                </div>
            ) : null}

            {providers.length === 0 ? <p>Все источники выключены. Включите хотя бы один источник вверху.</p> : null}
            {loading && !result ? <SkeletonRows count={8} /> : null}

            {!loading && !error && result && total === 0 ? (
                <div className="search-empty">
                    <EmptyState
                        icon="search"
                        title="Ничего не нашлось"
                        description="Попробуйте изменить фильтры или запрос и проверить раскладку."
                    />
                    <div className="search-suggestions centered">
                        {SUGGESTIONS.slice(0, 4).map((suggestion) => (
                            <button
                                key={suggestion}
                                type="button"
                                className="suggestion-chip"
                                onClick={() => onSuggestion(suggestion)}
                            >
                                {suggestion}
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}

            {result && total > 0 ? (
                <div className="result-groups">
                    {providers.map((provider) => {
                        const tracks = filteredTracks.filter((track) => track.provider === provider);
                        if (tracks.length === 0) return null;
                        return (
                            <section className="result-group" key={provider}>
                                <header className="result-group-header">
                                    <div className="result-group-title">
                                        <ProviderBadge provider={provider} />
                                        <span className="result-count">{tracks.length}</span>
                                    </div>
                                    <div className="result-group-actions">
                                        <button
                                            type="button"
                                            className="button button-small button-ghost"
                                            onClick={() => void playFromList(tracks, tracks[0]!)}
                                        >
                                            <Icon name="play" size={14} />
                                            Играть
                                        </button>
                                        <button
                                            type="button"
                                            className="button button-small button-ghost"
                                            title="Перемешать этот источник"
                                            onClick={() => {
                                                const shuffled = shuffleCopy(tracks);
                                                void playFromList(shuffled, shuffled[0]!);
                                            }}
                                        >
                                            <Icon name="shuffle" size={14} />
                                        </button>
                                    </div>
                                </header>
                                <div className="track-list">
                                    {tracks.map((track, index) => (
                                        <TrackRow
                                            key={track.key}
                                            track={track}
                                            queue={tracks}
                                            index={index}
                                            compact
                                        />
                                    ))}
                                </div>
                            </section>
                        );
                    })}

                    {unavailable.length > 0 ? (
                        <p className="results-footnote">
                            {unavailable.map((id) => PROVIDER_LABELS[id]).join(', ')} не вернули
                            результатов по этому запросу.
                        </p>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
