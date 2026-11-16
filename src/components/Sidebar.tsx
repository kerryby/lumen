import { THEMES, themeSwatch } from '../lib/themes';
import { useAuthStore } from '../store/auth';
import { useLibraryStore } from '../store/library';
import { useSettingsStore } from '../store/settings';
import { Icon, type IconName } from './Icon';

export type ViewName = 'search' | 'library' | 'recommendations' | 'settings';

interface SidebarProps {
    view: ViewName;
    onNavigate: (view: ViewName) => void;
}

const NAV: Array<{ id: ViewName; label: string; icon: IconName }> = [
    { id: 'search', label: 'Поиск', icon: 'search' },
    { id: 'library', label: 'Библиотека', icon: 'library' },
    { id: 'recommendations', label: 'Для вас', icon: 'sparkles' },
    { id: 'settings', label: 'Настройки', icon: 'settings' },
];

export function Sidebar({ view, onNavigate }: SidebarProps) {
    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);
    const libraryCount = useLibraryStore((state) => state.tracks.length);
    const services = useSettingsStore((state) => state.services);
    const settings = useSettingsStore((state) => state.settings);
    const updateSettings = useSettingsStore((state) => state.update);

    const serviceRows = [
        {
            label: 'YouTube Music',
            state: services ? (services.youtube.configured ? 'ok' : 'off') : 'muted',
        },
        {
            label: 'SoundCloud',
            state: services ? (services.soundcloud.configured ? 'ok' : 'warn') : 'muted',
        },
        {
            label: 'Spotify',
            state: services ? (services.spotify.configured ? 'ok' : 'muted') : 'muted',
        },
        {
            label: 'VK Музыка',
            state: services ? (services.vk.configured ? 'ok' : 'muted') : 'muted',
        },
        {
            label: 'Яндекс.Музыка',
            state: services ? (services.yandex.mode === 'full' ? 'ok' : 'warn') : 'muted',
        },
    ];

    return (
        <aside className="sidebar">
            <div className="brand">
                <div className="brand-icon">
                    <img src="/icon.png" alt="" draggable={false} />
                </div>
                <div>
                    <div className="brand-name">Lumen</div>
                    <div className="brand-sub">один плеер — пять источников</div>
                </div>
            </div>

            <nav className="nav">
                {NAV.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        className={`nav-button ${view === item.id ? 'is-active' : ''}`}
                        title={item.label}
                        onClick={() => onNavigate(item.id)}
                    >
                        <Icon name={item.icon} size={19} />
                        <span>{item.label}</span>
                        {item.id === 'library' && libraryCount > 0 ? (
                            <span className="nav-badge">{libraryCount}</span>
                        ) : null}
                    </button>
                ))}
            </nav>

            <div className="sidebar-section">
                <div className="sidebar-label">Источники</div>
                <button
                    type="button"
                    className="service-list"
                    onClick={() => onNavigate('settings')}
                    title="Настроить источники"
                >
                    {serviceRows.map((row) => (
                        <span className="service-row" key={row.label}>
                            <span className={`status-dot is-${row.state}`} />
                            <span>{row.label}</span>
                        </span>
                    ))}
                </button>
            </div>

            <div className="sidebar-section sidebar-themes">
                <div className="sidebar-label">Тема</div>
                <div className="theme-choices">
                    {THEMES.map((theme) => (
                        <button
                            key={theme.id}
                            type="button"
                            className={`theme-choice ${settings.theme === theme.id ? 'is-active' : ''}`}
                            title={theme.name}
                            onClick={() => updateSettings({ theme: theme.id })}
                        >
                            <span
                                className="theme-choice-swatch"
                                style={{ background: themeSwatch(theme) }}
                            />
                            <span className="theme-choice-name">{theme.short ?? theme.name}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div className="sidebar-spacer" />

            {user ? (
                <div className="profile">
                    <div className="profile-avatar">{user.displayName.slice(0, 1).toUpperCase()}</div>
                    <div className="profile-text">
                        <div className="profile-name">{user.displayName}</div>
                        <div className="profile-login">@{user.username}</div>
                    </div>
                    <button
                        type="button"
                        className="icon-button"
                        title="Выйти"
                        aria-label="Выйти"
                        onClick={() => void logout()}
                    >
                        <Icon name="logout" size={17} />
                    </button>
                </div>
            ) : null}
        </aside>
    );
}
