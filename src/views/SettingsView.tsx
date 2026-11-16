import { useEffect, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { DEFAULT_SETTINGS, EQ_PRESET_LABELS, EQ_PRESETS } from '../../shared/defaults';
import type { AudioQuality, ThemeId } from '../../shared/types';
import { useAuthStore } from '../store/auth';
import { useSettingsStore } from '../store/settings';
import { THEMES, themeSwatch } from '../lib/themes';
import { Icon } from '../components/Icon';
import { ProviderBadge } from '../components/ProviderBadge';
import { Switch } from '../components/Switch';
import { showToast } from '../components/Toasts';

const QUALITY_OPTIONS: Array<{ id: AudioQuality; label: string; hint: string }> = [
    { id: 'best', label: 'Максимум', hint: 'FLAC или 320 кбит/с — если источник отдаёт' },
    { id: 'high', label: 'Высокое', hint: 'MP3 320 кбит/с, меньше нагрузки на сеть' },
    { id: 'normal', label: 'Экономное', hint: '128 кбит/с для слабого соединения' },
];

function openExternal(url: string): void {
    if (window.lumen) {
        window.lumen.openExternal(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

export function SettingsView() {
    const user = useAuthStore((state) => state.user);
    const updateDisplayName = useAuthStore((state) => state.updateDisplayName);
    const settings = useSettingsStore((state) => state.settings);
    const update = useSettingsStore((state) => state.update);
    const services = useSettingsStore((state) => state.services);
    const credentials = useSettingsStore((state) => state.credentials);
    const error = useSettingsStore((state) => state.error);
    const status = useSettingsStore((state) => state.status);
    const busyCredentials = useSettingsStore((state) => state.busyCredentials);
    const saveCredentials = useSettingsStore((state) => state.saveCredentials);
    const refreshServices = useSettingsStore((state) => state.refreshServices);
    const loadSettings = useSettingsStore((state) => state.load);
    const dismissError = useSettingsStore((state) => state.dismissError);

    const [displayName, setDisplayName] = useState(user?.displayName ?? '');
    const [savingName, setSavingName] = useState(false);
    const [soundcloudId, setSoundcloudId] = useState('');
    const [yandexToken, setYandexToken] = useState('');
    const [vkToken, setVkToken] = useState('');
    const [spotifyId, setSpotifyId] = useState('');
    const [spotifySecret, setSpotifySecret] = useState('');
    const [savingService, setSavingService] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    useEffect(() => {
        setDisplayName(user?.displayName ?? '');
    }, [user?.id, user?.displayName]);

    const saveName = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        const nextName = displayName.trim();
        if (!user || savingName) return;
        if (!nextName) {
            showToast('Имя не может быть пустым', 'error');
            return;
        }
        if (nextName === user.displayName) {
            return;
        }
        setSavingName(true);
        const ok = await updateDisplayName(nextName);
        setSavingName(false);
        if (ok) {
            showToast('Имя обновлено', 'success');
        } else {
            const message = useAuthStore.getState().error;
            showToast(message ?? 'Не удалось изменить имя', 'error');
            useAuthStore.getState().dismissError();
        }
    };

    const saveCredential = async (
        key: string,
        payload: Parameters<typeof saveCredentials>[0],
        successMessage: string,
        clear: () => void,
    ): Promise<void> => {
        setSavingService(key);
        const ok = await saveCredentials(payload);
        setSavingService(null);
        if (ok) {
            clear();
            showToast(successMessage, 'success');
            return;
        }
        const message = useSettingsStore.getState().error;
        showToast(message ?? 'Не удалось сохранить доступы', 'error');
        dismissError();
    };

    const refresh = async (): Promise<void> => {
        setRefreshing(true);
        await refreshServices();
        setRefreshing(false);
        showToast('Статус сервисов обновлён', 'info');
    };

    const resetSettings = (): void => {
        update({ ...DEFAULT_SETTINGS, eqBands: [...DEFAULT_SETTINGS.eqBands] });
        showToast('Настройки сброшены к значениям по умолчанию', 'info');
    };

    const anyCredentialBusy = busyCredentials || savingService !== null;
    const yandexReady = services?.yandex.mode === 'full';
    const spotifyReady = services?.spotify.configured ?? false;
    const vkReady = services?.vk.configured ?? false;

    return (
        <div className="view settings-view">
            <header className="view-header">
                <div>
                    <span className="section-kicker">
                        <Icon name="settings" size={15} />
                        всё в одном месте
                    </span>
                    <h1>Настройки</h1>
                    <p>Внешний вид, звук, источники и ваш аккаунт.</p>
                </div>
                <div className="view-header-actions">
                    <button type="button" className="button button-ghost button-small" onClick={resetSettings}>
                        <Icon name="refresh" size={15} />
                        Сбросить
                    </button>
                </div>
            </header>

            {error ? (
                <div className="inline-error" role="alert">
                    <Icon name="close" size={16} />
                    <span>{error}</span>
                    <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                            dismissError();
                            void loadSettings();
                        }}
                    >
                        Повторить
                    </button>
                    <button type="button" className="icon-button" aria-label="Скрыть" onClick={dismissError}>
                        <Icon name="close" size={14} />
                    </button>
                </div>
            ) : null}

            <section className="settings-section">
                <div className="settings-section-head">
                    <h2>Аккаунт</h2>
                    <span>Профиль и сессия</span>
                </div>
                <div className="settings-card account-card">
                    <div className="account-identity">
                        <div className="account-avatar">
                            {(user?.displayName ?? 'L').slice(0, 1).toUpperCase()}
                        </div>
                        <div>
                            <div className="account-name">{user?.displayName}</div>
                            <div className="account-login">@{user?.username}</div>
                        </div>
                    </div>
                    <form className="account-form" onSubmit={(event) => void saveName(event)}>
                        <label className="field">
                            <span className="field-label">Отображаемое имя</span>
                            <input
                                className="field-input"
                                type="text"
                                value={displayName}
                                maxLength={40}
                                onChange={(event) => setDisplayName(event.target.value)}
                            />
                        </label>
                        <button
                            type="submit"
                            className="button button-accent button-small"
                            disabled={
                                savingName ||
                                !displayName.trim() ||
                                displayName.trim() === user?.displayName
                            }
                        >
                            {savingName ? <span className="button-spinner" /> : null}
                            Сохранить
                        </button>
                    </form>
                </div>
            </section>

            <section className="settings-section">
                <div className="settings-section-head">
                    <h2>Оформление</h2>
                    <span>Тёмная, светлая, бумага и цвет трека</span>
                </div>
                <div className="theme-grid">
                    {THEMES.map((theme) => (
                        <button
                            key={theme.id}
                            type="button"
                            className={`theme-card ${settings.theme === theme.id ? 'is-active' : ''}`}
                            onClick={() => update({ theme: theme.id as ThemeId })}
                        >
                            <span className="theme-card-preview" style={{ background: themeSwatch(theme) }}>
                                <span className="theme-card-shadow" />
                                <span className="theme-card-lines">
                                    <span />
                                    <span />
                                </span>
                            </span>
                            <span className="theme-card-name">{theme.name}</span>
                            {settings.theme === theme.id ? (
                                <span className="theme-card-check">
                                    <Icon name="check" size={13} />
                                </span>
                            ) : null}
                        </button>
                    ))}
                </div>
                {settings.theme === 'auto' ? (
                    <p className="settings-note">
                        <Icon name="sparkles" size={15} />
                        Акцент и фон подстраиваются под обложку текущего трека.
                    </p>
                ) : null}
            </section>

            <section className="settings-section">
                <div className="settings-section-head">
                    <h2>Воспроизведение</h2>
                    <span>Качество, переходы и эквалайзер</span>
                </div>

                <div className="settings-card">
                    <div className="setting-row">
                        <div className="setting-info">
                            <span className="setting-label">Качество звука</span>
                            <span className="setting-hint">
                                {QUALITY_OPTIONS.find((option) => option.id === settings.quality)?.hint}
                            </span>
                        </div>
                        <div className="segmented">
                            {QUALITY_OPTIONS.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    className={settings.quality === option.id ? 'is-active' : ''}
                                    onClick={() => update({ quality: option.id })}
                                >
                                    {option.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="setting-row">
                        <div className="setting-info">
                            <span className="setting-label">Плавный переход</span>
                            <span className="setting-hint">
                                {settings.crossfadeEnabled
                                    ? `Перекрёстное затухание ${settings.crossfadeSec} с`
                                    : 'Треки сменяются без наложения'}
                            </span>
                        </div>
                        <Switch
                            checked={settings.crossfadeEnabled}
                            label="Плавный переход между треками"
                            onChange={(enabled) => update({ crossfadeEnabled: enabled })}
                        />
                    </div>
                    <div className={`setting-slider ${settings.crossfadeEnabled ? '' : 'is-disabled'}`}>
                        <input
                            type="range"
                            className="range"
                            min={1}
                            max={20}
                            step={1}
                            value={settings.crossfadeSec}
                            disabled={!settings.crossfadeEnabled}
                            aria-label="Длительность перехода"
                            style={{ '--seek': `${((settings.crossfadeSec - 1) / 19) * 100}%` } as CSSProperties}
                            onChange={(event) => update({ crossfadeSec: Number(event.target.value) })}
                        />
                        <span>{settings.crossfadeSec} с</span>
                    </div>

                    <div className="setting-row">
                        <div className="setting-info">
                            <span className="setting-label">Эквалайзер</span>
                            <span className="setting-hint">
                                {settings.eqEnabled
                                    ? `Включён · ${EQ_PRESET_LABELS[settings.eqPreset] ?? 'Свои настройки'}`
                                    : 'Выключен — звук идёт без обработки'}
                            </span>
                        </div>
                        <Switch
                            checked={settings.eqEnabled}
                            label="Включить эквалайзер"
                            onChange={(enabled) => update({ eqEnabled: enabled })}
                        />
                    </div>
                    <div className="preset-row settings-presets">
                        {Object.keys(EQ_PRESETS).map((preset) => (
                            <button
                                key={preset}
                                type="button"
                                className={`preset-chip ${settings.eqPreset === preset ? 'is-active' : ''}`}
                                onClick={() =>
                                    update({
                                        eqPreset: preset,
                                        eqBands: [...(EQ_PRESETS[preset] ?? [])],
                                    })
                                }
                            >
                                {EQ_PRESET_LABELS[preset] ?? preset}
                            </button>
                        ))}
                        <span className="settings-note-inline">
                            Точная настройка полос — в панели эквалайзера у плеера.
                        </span>
                    </div>
                </div>
            </section>

            <section className="settings-section">
                <div className="settings-section-head">
                    <h2>Источники</h2>
                    <button
                        type="button"
                        className="text-button"
                        disabled={refreshing}
                        onClick={() => void refresh()}
                    >
                        <Icon name="refresh" size={14} />
                        {refreshing ? 'Проверяем…' : 'Проверить статус'}
                    </button>
                </div>

                <div className="service-cards">
                    <article className="service-card">
                        <header className="service-head">
                            <ProviderBadge provider="youtube" />
                            <span className={`service-badge ${services?.youtube.configured ? 'is-ok' : 'is-off'}`}>
                                {services?.youtube.configured
                                    ? `yt-dlp ${services.youtube.version ?? ''}`.trim()
                                    : 'yt-dlp не найден'}
                            </span>
                        </header>
                        <p className="service-description">
                            YouTube Music работает через системный yt-dlp и отдаёт полные треки.
                            Он же служит полным звуком для Spotify и Яндекс.Музыки без токена.
                            Если yt-dlp нет, установите пакет <code>yt-dlp</code> в своей системе —
                            Lumen не ставит его сам.
                        </p>
                        <div className="field-actions">
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                disabled={refreshing}
                                onClick={() => void refresh()}
                            >
                                <Icon name="refresh" size={14} />
                                Проверить снова
                            </button>
                        </div>
                    </article>

                    <article className="service-card">
                        <header className="service-head">
                            <ProviderBadge provider="soundcloud" />
                            <span className={`service-badge ${credentials?.soundcloudClientId ? 'is-ok' : 'is-auto'}`}>
                                {credentials?.soundcloudClientId ? 'свой Client ID' : 'автоопределение'}
                            </span>
                        </header>
                        <p className="service-description">
                            Поиск и полные HLS-потоки работают без настройки. Свой Client ID нужен,
                            только если автоматический перестанет находиться. 30-секундные отрывки
                            в выдачу не попадают.
                        </p>
                        <label className="field">
                            <span className="field-label">Client ID</span>
                            <input
                                className="field-input"
                                type="text"
                                value={soundcloudId}
                                spellCheck={false}
                                placeholder={
                                    credentials?.soundcloudClientId
                                        ? 'Сохранён — введите новый, чтобы заменить'
                                        : 'Вставьте client_id из SoundCloud'
                                }
                                onChange={(event) => setSoundcloudId(event.target.value)}
                            />
                        </label>
                        <div className="field-actions">
                            <button
                                type="button"
                                className="button button-accent button-small"
                                disabled={!soundcloudId.trim() || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'soundcloud',
                                        { soundcloudClientId: soundcloudId },
                                        'Client ID SoundCloud сохранён',
                                        () => setSoundcloudId(''),
                                    )
                                }
                            >
                                {savingService === 'soundcloud' ? <span className="button-spinner" /> : null}
                                Сохранить
                            </button>
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                disabled={!credentials?.soundcloudClientId || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'soundcloud-clear',
                                        { soundcloudClientId: '' },
                                        'SoundCloud снова определяется автоматически',
                                        () => setSoundcloudId(''),
                                    )
                                }
                            >
                                Сбросить
                            </button>
                        </div>
                    </article>

                    <article className="service-card">
                        <header className="service-head">
                            <ProviderBadge provider="spotify" />
                            <span className={`service-badge ${spotifyReady ? 'is-ok' : 'is-warn'}`}>
                                {spotifyReady ? 'поиск включён' : 'нужны ключи'}
                            </span>
                        </header>
                        <p className="service-description">
                            Создайте приложение в Spotify for Developers и скопируйте Client ID и
                            Client Secret. Поиск идёт в Spotify, а звук — полный трек из YouTube
                            Music, без 30-секундных превью.
                        </p>
                        <div className="field-grid">
                            <label className="field">
                                <span className="field-label">Client ID</span>
                                <input
                                    className="field-input"
                                    type="text"
                                    value={spotifyId}
                                    spellCheck={false}
                                    placeholder={
                                        credentials?.spotifyClientIdPreview ?? 'Например, 8f1c…'
                                    }
                                    onChange={(event) => setSpotifyId(event.target.value)}
                                />
                            </label>
                            <label className="field">
                                <span className="field-label">Client Secret</span>
                                <input
                                    className="field-input"
                                    type="password"
                                    value={spotifySecret}
                                    autoComplete="off"
                                    placeholder={
                                        credentials?.spotifyClientSecret ? 'Сохранён' : 'Секрет приложения'
                                    }
                                    onChange={(event) => setSpotifySecret(event.target.value)}
                                />
                            </label>
                        </div>
                        <div className="field-actions">
                            <button
                                type="button"
                                className="button button-accent button-small"
                                disabled={
                                    (!spotifyId.trim() && !spotifySecret.trim()) || anyCredentialBusy
                                }
                                onClick={() =>
                                    void saveCredential(
                                        'spotify',
                                        {
                                            spotifyClientId: spotifyId.trim() || undefined,
                                            spotifyClientSecret: spotifySecret.trim() || undefined,
                                        },
                                        'Ключи Spotify сохранены',
                                        () => {
                                            setSpotifyId('');
                                            setSpotifySecret('');
                                        },
                                    )
                                }
                            >
                                {savingService === 'spotify' ? <span className="button-spinner" /> : null}
                                Сохранить
                            </button>
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                disabled={
                                    (!credentials?.spotifyClientId &&
                                        !credentials?.spotifyClientSecret) ||
                                    anyCredentialBusy
                                }
                                onClick={() =>
                                    void saveCredential(
                                        'spotify-clear',
                                        { spotifyClientId: '', spotifyClientSecret: '' },
                                        'Ключи Spotify удалены',
                                        () => {
                                            setSpotifyId('');
                                            setSpotifySecret('');
                                        },
                                    )
                                }
                            >
                                Удалить
                            </button>
                            <button
                                type="button"
                                className="text-button"
                                onClick={() => openExternal('https://developer.spotify.com/dashboard')}
                            >
                                <Icon name="external" size={14} />
                                Открыть кабинет Spotify
                            </button>
                        </div>
                    </article>

                    <article className="service-card">
                        <header className="service-head">
                            <ProviderBadge provider="vk" />
                            <span className={`service-badge ${vkReady ? 'is-ok' : 'is-warn'}`}>
                                {vkReady ? 'полные треки' : 'нужен токен'}
                            </span>
                        </header>
                        <p className="service-description">
                            VK Музыка ищет и отдаёт полные треки по пользовательскому токену
                            с правом <code>audio</code>. Токен шифруется и остаётся на этом
                            компьютере; без него источник отключён.
                        </p>
                        <label className="field">
                            <span className="field-label">Токен VK</span>
                            <input
                                className="field-input"
                                type="password"
                                value={vkToken}
                                spellCheck={false}
                                autoComplete="off"
                                placeholder={
                                    credentials?.vkToken
                                        ? 'Сохранён — введите новый, чтобы заменить'
                                        : 'vk1.a…'
                                }
                                onChange={(event) => setVkToken(event.target.value)}
                            />
                        </label>
                        <div className="field-actions">
                            <button
                                type="button"
                                className="button button-accent button-small"
                                disabled={!vkToken.trim() || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'vk',
                                        { vkToken },
                                        'Токен VK сохранён',
                                        () => setVkToken(''),
                                    )
                                }
                            >
                                {savingService === 'vk' ? <span className="button-spinner" /> : null}
                                Сохранить
                            </button>
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                disabled={!credentials?.vkToken || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'vk-clear',
                                        { vkToken: '' },
                                        'Токен VK удалён',
                                        () => setVkToken(''),
                                    )
                                }
                            >
                                Удалить токен
                            </button>
                            <button
                                type="button"
                                className="text-button"
                                onClick={() => openExternal('https://dev.vk.com/')}
                            >
                                <Icon name="external" size={14} />
                                VK for Developers
                            </button>
                        </div>
                    </article>

                    <article className="service-card">
                        <header className="service-head">
                            <ProviderBadge provider="yandex" />
                            <span className={`service-badge ${yandexReady ? 'is-ok' : 'is-warn'}`}>
                                {yandexReady ? 'полное качество' : 'через YouTube'}
                            </span>
                        </header>
                        <p className="service-description">
                            С OAuth-токеном Яндекс.Музыка отдаёт полные треки и FLAC. Без токена
                            поиск идёт в Яндексе, а звук — из YouTube Music, тоже целиком.
                        </p>
                        <label className="field">
                            <span className="field-label">OAuth-токен</span>
                            <input
                                className="field-input"
                                type="password"
                                value={yandexToken}
                                spellCheck={false}
                                autoComplete="off"
                                placeholder={
                                    credentials?.yandexToken
                                        ? 'Сохранён — введите новый, чтобы заменить'
                                        : 'y0_Ag…'
                                }
                                onChange={(event) => setYandexToken(event.target.value)}
                            />
                        </label>
                        <div className="field-actions">
                            <button
                                type="button"
                                className="button button-accent button-small"
                                disabled={!yandexToken.trim() || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'yandex',
                                        { yandexToken },
                                        'Токен Яндекс.Музыки сохранён',
                                        () => setYandexToken(''),
                                    )
                                }
                            >
                                {savingService === 'yandex' ? <span className="button-spinner" /> : null}
                                Сохранить
                            </button>
                            <button
                                type="button"
                                className="button button-ghost button-small"
                                disabled={!credentials?.yandexToken || anyCredentialBusy}
                                onClick={() =>
                                    void saveCredential(
                                        'yandex-clear',
                                        { yandexToken: '' },
                                        'Токен Яндекс.Музыки удалён',
                                        () => setYandexToken(''),
                                    )
                                }
                            >
                                Удалить токен
                            </button>
                        </div>
                    </article>
                </div>

                <p className="settings-note">
                    <Icon name="key" size={15} />
                    Ключи и токены шифруются и хранятся только на этом компьютере.
                </p>
            </section>

            <section className="settings-section">
                <div className="settings-section-head">
                    <h2>О приложении</h2>
                    <span>Lumen 0.1</span>
                </div>
                <div className="settings-card about-card">
                    <div className="about-brand">
                        <img src="/icon.png" alt="" draggable={false} />
                        <div>
                            <strong>Lumen</strong>
                            <span>один плеер — пять источников</span>
                        </div>
                    </div>
                    <div className="about-meta">
                        <span>Electron {window.lumen?.versions.electron ?? '—'}</span>
                        <span>Chromium {window.lumen?.versions.chrome ?? '—'}</span>
                        <span>Node {window.lumen?.versions.node ?? '—'}</span>
                        <span>Данные локальные</span>
                    </div>
                    {status === 'loading' ? <span className="settings-note-inline">Загружаем настройки…</span> : null}
                </div>
            </section>
        </div>
    );
}
