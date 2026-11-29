import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProviderId, RecommendationType, SearchResponse, Track } from '../shared/types';
import { AuthScreen } from './components/AuthScreen';
import { EqualizerBars } from './components/EqualizerBars';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar, type ViewName } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { ToastViewport, showToast } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { api } from './lib/api';
import { extractPalette } from './lib/palette';
import type { FamiliarityFilter, LanguageFilter } from './lib/track-filters';
import { applyAccent, applyAutoBackdrop, applyTheme } from './lib/themes';
import { audioEngine, resetPlayer, usePlayerStore } from './store/player';
import { useAuthStore } from './store/auth';
import { useLibraryStore } from './store/library';
import { useSettingsStore } from './store/settings';
import { LibraryView } from './views/LibraryView';
import { RecommendationsView } from './views/RecommendationsView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';

function Splash() {
    return (
        <div className="splash">
            <div className="splash-glow" aria-hidden="true" />
            <div className="splash-logo">
                <img src="/icon.png" alt="" draggable={false} />
            </div>
            <div className="splash-name">Lumen</div>
            <div className="splash-status">
                <EqualizerBars />
                <span>включаем свет</span>
            </div>
        </div>
    );
}

export function App() {
    const authStatus = useAuthStore((state) => state.status);
    const user = useAuthStore((state) => state.user);
    const initAuth = useAuthStore((state) => state.init);
    const settings = useSettingsStore((state) => state.settings);
    const services = useSettingsStore((state) => state.services);
    const settingsError = useSettingsStore((state) => state.error);
    const loadSettings = useSettingsStore((state) => state.load);
    const loadLibrary = useLibraryStore((state) => state.load);
    const libraryError = useLibraryStore((state) => state.error);
    const playerError = usePlayerStore((state) => state.error);
    const currentTrack = usePlayerStore((state) => state.currentTrack);

    const [view, setView] = useState<ViewName>('search');
    const [query, setQuery] = useState('');
    const [providers, setProviders] = useState<ProviderId[]>([
        'youtube',
        'soundcloud',
        'spotify',
        'yandex',
    ]);
    const [searchResult, setSearchResult] = useState<SearchResponse | null>(null);
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [searchNonce, setSearchNonce] = useState(0);
    const [searchLanguage, setSearchLanguage] = useState<LanguageFilter>('all');
    const [searchFamiliarity, setSearchFamiliarity] = useState<FamiliarityFilter>('all');
    const [recommendationLanguage, setRecommendationLanguage] = useState<LanguageFilter>('all');
    const [recommendationFamiliarity, setRecommendationFamiliarity] = useState<FamiliarityFilter>('all');
    const [recommendationType, setRecommendationType] = useState<RecommendationType>('library');
    const [recommendationAlbum, setRecommendationAlbum] = useState<{ album: string; artist: string } | null>(null);

    const [recommendations, setRecommendations] = useState<Track[]>([]);
    const [recommendationReason, setRecommendationReason] = useState('');
    const [recommendationsLoading, setRecommendationsLoading] = useState(false);
    const [recommendationsLoadingMore, setRecommendationsLoadingMore] = useState(false);
    const [recommendationsHasMore, setRecommendationsHasMore] = useState(false);
    const [recommendationsError, setRecommendationsError] = useState<string | null>(null);
    const [recommendationsMoreError, setRecommendationsMoreError] = useState<string | null>(null);
    const [recommendationsAttempted, setRecommendationsAttempted] = useState(false);
    const recommendationsRequest = useRef(0);
    const recommendationsOffset = useRef(0);
    const recommendationsHasMoreRef = useRef(false);
    const recommendationsBusy = useRef(false);
    const contentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        void initAuth();
    }, [initAuth]);

    useEffect(() => {
        if (!user) return;
        void loadSettings();
        void loadLibrary();
    }, [user?.id, loadSettings, loadLibrary]);

    useEffect(() => {
        if (user || authStatus !== 'ready') {
            return;
        }
        recommendationsRequest.current += 1;
        resetPlayer();
        useSettingsStore.getState().reset();
        useLibraryStore.getState().reset();
        setView('search');
        setQuery('');
        setSearchResult(null);
        setSearching(false);
        setSearchError(null);
        setRecommendations([]);
        setRecommendationReason('');
        setRecommendationsLoading(false);
        setRecommendationsLoadingMore(false);
        setRecommendationsHasMore(false);
        setRecommendationsError(null);
        setRecommendationsMoreError(null);
        setRecommendationsAttempted(false);
        setRecommendationType('library');
        setRecommendationAlbum(null);
        recommendationsOffset.current = 0;
        recommendationsHasMoreRef.current = false;
        recommendationsBusy.current = false;
    }, [user, authStatus]);

    useEffect(() => {
        applyTheme(settings.theme);
        document.documentElement.dataset.appearance = settings.appearance;
        if (settings.theme === 'custom') {
            const value = settings.customColor;
            const rgb: [number, number, number] = [
                parseInt(value.slice(1, 3), 16),
                parseInt(value.slice(3, 5), 16),
                parseInt(value.slice(5, 7), 16),
            ];
            applyAccent(rgb, rgb);
            applyAutoBackdrop(rgb);
            return undefined;
        }
        if (settings.theme !== 'auto') {
            return undefined;
        }
        let cancelled = false;
        void extractPalette(currentTrack?.artworkUrl).then((palette) => {
            if (!cancelled) {
                applyAccent(palette.accent, palette.accent2);
                applyAutoBackdrop(palette.accent);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [settings.theme, settings.customColor, settings.appearance, currentTrack?.artworkUrl]);

    useEffect(() => {
        audioEngine().setEq(settings.eqEnabled, settings.eqBands);
    }, [settings.eqEnabled, settings.eqBands]);

    useEffect(() => {
        audioEngine().setCrossfade(settings.crossfadeEnabled, settings.crossfadeSec);
    }, [settings.crossfadeEnabled, settings.crossfadeSec]);

    useEffect(() => {
        audioEngine().setPlaybackRate(settings.playbackRate);
    }, [settings.playbackRate]);

    useEffect(() => {
        contentRef.current?.scrollTo({ top: 0 });
    }, [view, query]);

    useEffect(() => {
        document.title = currentTrack ? `${currentTrack.title} — Lumen` : 'Lumen';
    }, [currentTrack]);

    useEffect(() => {
        if (!playerError) return;
        showToast(playerError, 'error');
        usePlayerStore.getState().dismissError();
    }, [playerError]);

    useEffect(() => {
        if (!libraryError) return;
        showToast(libraryError, 'error');
        useLibraryStore.getState().dismissError();
    }, [libraryError]);

    useEffect(() => {
        if (!settingsError || view === 'settings') return;
        showToast(settingsError, 'error');
        useSettingsStore.getState().dismissError();
    }, [settingsError, view]);

    useEffect(() => {
        if (!services) return;
        setProviders((current) => {
            const next = current.filter((id) => {
                if (id === 'soundcloud' || id === 'yandex') {
                    return true;
                }
                if (id === 'youtube') return services.youtube.configured;
                if (id === 'spotify') return services.spotify.configured;
                return false;
            });
            if (next.length === current.length) {
                return current;
            }
            return next;
        });
    }, [services]);

    useEffect(() => {
        const trimmed = query.trim();
        if (trimmed.length < 2 || providers.length === 0) {
            setSearchResult(null);
            setSearchError(null);
            setSearching(false);
            return undefined;
        }
        const controller = new AbortController();
        setSearchResult(null);
        setSearchError(null);
        setSearching(true);
        const timer = window.setTimeout(() => {
            void api
                .search(trimmed, providers, 10, controller.signal)
                .then((result) => {
                    if (!controller.signal.aborted) {
                        setSearchResult(result);
                    }
                })
                .catch((error: unknown) => {
                    if (controller.signal.aborted) return;
                    setSearchError(
                        error instanceof Error ? error.message : 'Не удалось выполнить поиск',
                    );
                    setSearchResult(null);
                })
                .finally(() => {
                    if (!controller.signal.aborted) {
                        setSearching(false);
                    }
                });
        }, 420);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [query, providers, searchNonce]);

    const loadRecommendations = useCallback(
        async (mode: 'initial' | 'refresh' | 'more' = 'initial'): Promise<void> => {
            const isMore = mode === 'more';
            if (recommendationsBusy.current) {
                return;
            }
            if (isMore && !recommendationsHasMoreRef.current) {
                return;
            }
            const requestId = ++recommendationsRequest.current;
            recommendationsBusy.current = true;
            setRecommendationsAttempted(true);
            setRecommendationsMoreError(null);
            if (isMore) {
                setRecommendationsLoadingMore(true);
            } else {
                setRecommendationsLoading(true);
                setRecommendationsError(null);
                if (mode === 'refresh') {
                    setRecommendations([]);
                    setRecommendationReason('');
                    setRecommendationsHasMore(false);
                    recommendationsOffset.current = 0;
                    recommendationsHasMoreRef.current = false;
                }
            }
            try {
                const offset = isMore ? recommendationsOffset.current : 0;
                const response = await api.recommendations(offset, 24, mode === 'refresh', recommendationType, recommendationAlbum?.album, recommendationAlbum?.artist);
                if (requestId !== recommendationsRequest.current) return;
                setRecommendations((previous) =>
                    isMore ? [...previous, ...response.tracks] : response.tracks,
                );
                setRecommendationReason(response.reason);
                setRecommendationsError(null);
                const hasMore = response.hasMore && response.tracks.length > 0;
                recommendationsOffset.current = response.nextOffset;
                recommendationsHasMoreRef.current = hasMore;
                setRecommendationsHasMore(hasMore);
            } catch (error) {
                if (requestId !== recommendationsRequest.current) return;
                const message =
                    error instanceof Error ? error.message : 'Не удалось собрать рекомендации';
                if (isMore) {
                    setRecommendationsMoreError(message);
                } else {
                    setRecommendationsError(message);
                }
            } finally {
                if (requestId === recommendationsRequest.current) {
                    recommendationsBusy.current = false;
                    if (isMore) {
                        setRecommendationsLoadingMore(false);
                    } else {
                        setRecommendationsLoading(false);
                    }
                }
            }
        },
        [recommendationType, recommendationAlbum],
    );

    useEffect(() => {
        recommendationsRequest.current += 1;
        recommendationsBusy.current = false;
        recommendationsOffset.current = 0;
        recommendationsHasMoreRef.current = false;
        setRecommendations([]);
        setRecommendationReason('');
        setRecommendationsLoading(false);
        setRecommendationsLoadingMore(false);
        setRecommendationsHasMore(false);
        setRecommendationsError(null);
        setRecommendationsMoreError(null);
        setRecommendationsAttempted(false);
    }, [recommendationType, recommendationAlbum]);

    const loadMoreRecommendations = useCallback((): void => {
        void loadRecommendations('more');
    }, [loadRecommendations]);

    useEffect(() => {
        if (view !== 'recommendations' || !user || recommendationsAttempted || recommendationsBusy.current || (recommendationType === 'album' && !recommendationAlbum)) {
            return;
        }
        void loadRecommendations();
    }, [view, user, recommendationsAttempted, loadRecommendations, recommendationType, recommendationAlbum]);

    const handleQueryChange = (value: string): void => {
        setQuery(value);
        if (value.trim()) {
            setView('search');
        }
    };

    const openSearch = (nextQuery = ''): void => {
        setQuery(nextQuery);
        setView('search');
    };

    return (
        <div className="app">
            <TitleBar title="Lumen" />
            <ToastViewport />

            {authStatus !== 'ready' ? (
                <Splash />
            ) : !user ? (
                <AuthScreen />
            ) : (
                <div className="app-body">
                    <div className="workspace">
                        <Sidebar view={view} onNavigate={setView} />
                        <main className="main">
                            <TopBar
                                query={query}
                                onQueryChange={handleQueryChange}
                                providers={providers}
                                onProvidersChange={setProviders}
                                services={services}
                            />
                            <div className="content" ref={contentRef}>
                                {view === 'search' ? (
                                    <SearchView
                                        query={query}
                                        providers={providers}
                                        result={searchResult}
                                        loading={searching}
                                        error={searchError}
                                        onSuggestion={openSearch}
                                        onRetry={() => setSearchNonce((value) => value + 1)}
                                        language={searchLanguage}
                                        familiarity={searchFamiliarity}
                                        onLanguageChange={setSearchLanguage}
                                        onFamiliarityChange={setSearchFamiliarity}
                                    />
                                ) : null}
                                {view === 'library' ? (
                                    <LibraryView onNavigateSearch={() => openSearch()} />
                                ) : null}
                                {view === 'recommendations' ? (
                                    <RecommendationsView
                                        tracks={recommendations.filter((track) => providers.includes(track.provider))}
                                        reason={recommendationReason}
                                        loading={recommendationsLoading}
                                        loadingMore={recommendationsLoadingMore}
                                        hasMore={recommendationsHasMore}
                                        error={recommendationsError}
                                        moreError={recommendationsMoreError}
                                        onRefresh={() => void loadRecommendations('refresh')}
                                        onLoadMore={loadMoreRecommendations}
                                        onNavigateSearch={() => openSearch()}
                                        type={recommendationType}
                                        album={recommendationAlbum}
                                        onTypeChange={setRecommendationType}
                                        onAlbumChange={setRecommendationAlbum}
                                        language={recommendationLanguage}
                                        familiarity={recommendationFamiliarity}
                                        onLanguageChange={setRecommendationLanguage}
                                        onFamiliarityChange={setRecommendationFamiliarity}
                                    />
                                ) : null}
                                {view === 'settings' ? <SettingsView /> : null}
                            </div>
                        </main>
                    </div>
                    <PlayerBar />
                </div>
            )}
        </div>
    );
}
