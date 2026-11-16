import { useEffect, useRef } from 'react';
import type { Track } from '../../shared/types';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { SkeletonCards } from '../components/Skeleton';
import { TrackCard } from '../components/TrackCard';

interface RecommendationsViewProps {
    tracks: Track[];
    reason: string;
    loading: boolean;
    loadingMore: boolean;
    hasMore: boolean;
    error: string | null;
    onRefresh: () => void;
    onLoadMore: () => void;
    onNavigateSearch: () => void;
}

export function RecommendationsView({
    tracks,
    reason,
    loading,
    loadingMore,
    hasMore,
    error,
    onRefresh,
    onLoadMore,
    onNavigateSearch,
}: RecommendationsViewProps) {
    const sentinel = useRef<HTMLDivElement>(null);
    const loadMoreRef = useRef(onLoadMore);

    useEffect(() => {
        loadMoreRef.current = onLoadMore;
    }, [onLoadMore]);

    useEffect(() => {
        if (!hasMore || loading || loadingMore) {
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
    }, [hasMore, loading, loadingMore, tracks.length]);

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

            {!loading && !error && tracks.length === 0 ? (
                <EmptyState
                    icon="sparkles"
                    title="Пока нечего рекомендовать"
                    description="Добавьте пару треков в библиотеку и послушайте музыку — подборка появится сама."
                    action={{ label: 'Найти музыку', onClick: onNavigateSearch }}
                />
            ) : null}

            {tracks.length > 0 ? (
                <>
                    <div className="card-grid">
                        {tracks.map((track) => (
                            <TrackCard key={track.key} track={track} queue={tracks} />
                        ))}
                    </div>
                    <div className="recommendation-sentinel" ref={sentinel}>
                        {loadingMore ? <SkeletonCards count={4} /> : null}
                        {!loadingMore && hasMore ? (
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                onClick={onLoadMore}
                            >
                                Показать ещё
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
