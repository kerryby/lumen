import { useEffect, useRef } from 'react';
import type { Track } from '../../shared/types';
import { filterTracks, type FamiliarityFilter, type LanguageFilter } from '../lib/track-filters';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { SkeletonCards } from '../components/Skeleton';
import { TrackCard } from '../components/TrackCard';
import { useLibraryStore } from '../store/library';

interface RecommendationsViewProps {
    tracks: Track[];
    reason: string;
    loading: boolean;
    loadingMore: boolean;
    hasMore: boolean;
    error: string | null;
    moreError?: string | null;
    onRefresh: () => void;
    onLoadMore: () => void;
    onNavigateSearch: () => void;
    language: LanguageFilter;
    familiarity: FamiliarityFilter;
    onLanguageChange: (value: LanguageFilter) => void;
    onFamiliarityChange: (value: FamiliarityFilter) => void;
}

export function RecommendationsView({
    tracks,
    reason,
    loading,
    loadingMore,
    hasMore,
    error,
    moreError,
    onRefresh,
    onLoadMore,
    onNavigateSearch,
    language,
    familiarity,
    onLanguageChange,
    onFamiliarityChange,
}: RecommendationsViewProps) {
    const library = useLibraryStore((state) => state.tracks);
    const visibleTracks = filterTracks(tracks, language, familiarity, new Set(library.map((track) => track.key)));
    const sentinel = useRef<HTMLDivElement>(null);
    const loadMoreRef = useRef(onLoadMore);

    useEffect(() => {
        loadMoreRef.current = onLoadMore;
    }, [onLoadMore]);

    useEffect(() => {
        if (!hasMore || loading || loadingMore || moreError) {
            return undefined;
        }
        const node = sentinel.current;
        if (!node) {
            return undefined;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    loadMoreRef.current();
                }
            },
            { rootMargin: '500px 0px' },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [hasMore, loading, loadingMore, moreError, tracks.length]);

    return (
        <div className="view recommendations-view">
            <header className="view-header">
                <div>
                    <span className="section-kicker">
                        <Icon name="sparkles" size={15} />
                        персональная подборка
                    </span>
                    <h1>Для вас</h1>
                    <p>{reason || 'Собираем музыку, которая вам понравится'}</p>
                </div>
                <div className="view-header-actions">
                    <button
                        type="button"
                        className="button button-ghost button-small"
                        disabled={loading}
                        onClick={onRefresh}
                    >
                        <Icon name="refresh" size={15} />
                        {loading ? 'Обновляем…' : 'Обновить'}
                    </button>
                </div>
            </header>

            <p className="settings-note">Язык определяется приблизительно по названию, знакомые — по библиотеке.</p>
            <div className="track-filters">
                <label>Язык
                    <select value={language} onChange={(event) => onLanguageChange(event.target.value as LanguageFilter)}>
                        <option value="all">Любой</option>
                        <option value="ru">Русский</option>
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
                    <button type="button" className="text-button" onClick={onRefresh}>
                        Повторить
                    </button>
                </div>
            ) : null}

            {loading && tracks.length === 0 ? (
                <div className="recommendation-loading">
                    <div className="recommendation-pulse">
                        <Icon name="sparkles" size={22} />
                    </div>
                    <h3>Подбираем треки</h3>
                    <p>Смотрим на вашу библиотеку и слушаем, что нравится.</p>
                    <SkeletonCards count={8} />
                </div>
            ) : null}

            {!loading && !error && tracks.length > 0 && visibleTracks.length === 0 ? (
                <p>Нет треков по выбранным фильтрам. Измените фильтры или загрузите ещё.</p>
            ) : null}

            {!loading && !error && tracks.length === 0 && !hasMore ? (
                <EmptyState
                    icon="sparkles"
                    title="Пока нечего рекомендовать"
                    description="Добавьте пару треков в библиотеку и послушайте музыку — подборка появится сама."
                    action={{ label: 'Найти музыку', onClick: onNavigateSearch }}
                />
            ) : null}

            {tracks.length > 0 || hasMore || loadingMore ? (
                <>
                    <div className="card-grid">
                        {visibleTracks.map((track) => (
                            <TrackCard key={track.key} track={track} queue={visibleTracks} />
                        ))}
                    </div>
                    <div className="recommendation-sentinel" ref={sentinel}>
                        {loadingMore ? <SkeletonCards count={4} /> : null}
                        {moreError ? <p role="alert">Не удалось загрузить ещё: {moreError}</p> : null}
                        {!loadingMore && hasMore ? (
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                onClick={onLoadMore}
                            >
                                {moreError ? 'Повторить загрузку' : 'Показать ещё'}
                            </button>
                        ) : null}
                        {!hasMore && !loadingMore ? (
                            <div className="recommendation-footer">
                                <Icon name="sparkles" size={15} />
                                Подборка закончилась — обновите её, чтобы собрать новую
                            </div>
                        ) : null}
                    </div>
                </>
            ) : null}
        </div>
    );
}
