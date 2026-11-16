import { useEffect, useRef } from 'react';
import { PROVIDER_IDS } from '../../shared/types';
import type { ProviderId, ServicesStatus } from '../../shared/types';
import { Icon } from './Icon';

interface TopBarProps {
    query: string;
    onQueryChange: (value: string) => void;
    providers: ProviderId[];
    onProvidersChange: (providers: ProviderId[]) => void;
    services: ServicesStatus | null;
}

const SHORT_LABELS: Record<ProviderId, string> = {
    youtube: 'YouTube',
    soundcloud: 'SoundCloud',
    spotify: 'Spotify',
    vk: 'VK',
    yandex: 'Яндекс',
};

function providerEnabled(id: ProviderId, services: ServicesStatus | null): boolean {
    if (!services) {
        return id !== 'spotify' && id !== 'vk';
    }
    if (id === 'spotify') return services.spotify.configured;
    if (id === 'youtube') return services.youtube.configured;
    if (id === 'vk') return services.vk.configured;
    return true;
}

export function TopBar({
    query,
    onQueryChange,
    providers,
    onProvidersChange,
    services,
}: TopBarProps) {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent): void => {
            const target = event.target as HTMLElement | null;
            const typing =
                target?.tagName === 'INPUT' ||
                target?.tagName === 'TEXTAREA' ||
                target?.isContentEditable;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                inputRef.current?.focus();
                inputRef.current?.select();
                return;
            }
            if (event.key === '/' && !typing) {
                event.preventDefault();
                inputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const toggleProvider = (id: ProviderId): void => {
        if (!providerEnabled(id, services)) {
            return;
        }
        if (providers.includes(id)) {
            if (providers.length === 1) return;
            onProvidersChange(providers.filter((provider) => provider !== id));
        } else {
            onProvidersChange([...providers, id]);
        }
    };

    return (
        <div className="topbar">
            <div className="search-field">
                <Icon name="search" size={19} />
                <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    placeholder="Трек, артист или альбом…"
                    aria-label="Поиск музыки"
                    spellCheck={false}
                    onChange={(event) => onQueryChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            onQueryChange('');
                            inputRef.current?.blur();
                        }
                    }}
                />
                {query ? (
                    <button
                        type="button"
                        className="icon-button search-clear"
                        title="Очистить"
                        aria-label="Очистить поиск"
                        onClick={() => {
                            onQueryChange('');
                            inputRef.current?.focus();
                        }}
                    >
                        <Icon name="close" size={15} />
                    </button>
                ) : (
                    <kbd className="search-kbd">{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
                )}
            </div>

            <div className="provider-filter">
                {PROVIDER_IDS.map((id) => {
                    const enabled = providerEnabled(id, services);
                    const active = providers.includes(id);
                    const detail = services?.[id]?.detail;
                    return (
                        <button
                            key={id}
                            type="button"
                            className={`provider-chip provider-${id} ${active ? 'is-active' : ''}`}
                            disabled={!enabled}
                            title={enabled ? detail ?? 'Включить источник' : detail ?? 'Источник не настроен'}
                            onClick={() => toggleProvider(id)}
                        >
                            <span className="provider-dot" />
                            {SHORT_LABELS[id]}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
