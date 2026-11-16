import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuthStore } from '../store/auth';
import { Icon } from './Icon';
import { showToast } from './Toasts';

type Mode = 'login' | 'register';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]+$/;

const FEATURES = [
    { icon: 'search' as const, title: '4 источника', text: 'SoundCloud, Spotify, Яндекс и YouTube' },
    { icon: 'sparkles' as const, title: 'Подборки', text: 'По вашей библиотеке и истории' },
    { icon: 'equalizer' as const, title: 'Свой звук', text: 'Эквалайзер и плавные переходы' },
];

export function AuthScreen() {
    const [mode, setMode] = useState<Mode>('login');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [displayName, setDisplayName] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const busy = useAuthStore((state) => state.busy);
    const error = useAuthStore((state) => state.error);
    const login = useAuthStore((state) => state.login);
    const register = useAuthStore((state) => state.register);
    const dismissError = useAuthStore((state) => state.dismissError);

    const switchMode = (next: Mode): void => {
        setMode(next);
        setFormError(null);
        setPassword('');
        setConfirm('');
        dismissError();
    };

    const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        if (busy) return;
        setFormError(null);
        dismissError();

        const name = username.trim();
        if (mode === 'register') {
            if (name.length < 3 || name.length > 32) {
                setFormError('Логин должен быть от 3 до 32 символов');
                return;
            }
            if (!USERNAME_PATTERN.test(name)) {
                setFormError('В логине допустимы латиница, цифры, точка, дефис и подчёркивание');
                return;
            }
            if (password.length < 8) {
                setFormError('Пароль должен быть не короче 8 символов');
                return;
            }
            if (password !== confirm) {
                setFormError('Пароли не совпадают');
                return;
            }
        } else if (!name || !password) {
            setFormError('Введите логин и пароль');
            return;
        }

        const ok =
            mode === 'login'
                ? await login(name, password)
                : await register(name, password, displayName.trim() || undefined);

        if (ok) {
            const user = useAuthStore.getState().user;
            showToast(`Добро пожаловать, ${user?.displayName ?? name}`, 'success');
        }
    };

    return (
        <div className="auth-screen">
            <div className="auth-glow auth-glow-one" aria-hidden="true" />
            <div className="auth-glow auth-glow-two" aria-hidden="true" />

            <section className="auth-card">
                <div className="auth-brand">
                    <img src="/icon.png" alt="" draggable={false} />
                    <span>Lumen</span>
                </div>

                <div className="auth-heading">
                    <h1>{mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h1>
                    <p>
                        {mode === 'login'
                            ? 'Войдите, чтобы вернуться к своей музыке и настройкам.'
                            : 'Один аккаунт для всех источников — на этом компьютере.'}
                    </p>
                </div>

                <div className="auth-tabs" role="tablist" aria-label="Вход или регистрация">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'login'}
                        className={mode === 'login' ? 'is-active' : ''}
                        onClick={() => switchMode('login')}
                    >
                        Вход
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'register'}
                        className={mode === 'register' ? 'is-active' : ''}
                        onClick={() => switchMode('register')}
                    >
                        Регистрация
                    </button>
                </div>

                <form className="auth-form" onSubmit={(event) => void onSubmit(event)}>
                    {mode === 'register' ? (
                        <label className="field">
                            <span className="field-label">Как вас зовут</span>
                            <input
                                className="field-input"
                                type="text"
                                value={displayName}
                                maxLength={40}
                                placeholder="Необязательно"
                                autoComplete="nickname"
                                onChange={(event) => setDisplayName(event.target.value)}
                            />
                        </label>
                    ) : null}

                    <label className="field">
                        <span className="field-label">Логин</span>
                        <input
                            className="field-input"
                            type="text"
                            value={username}
                            autoFocus
                            autoComplete="username"
                            spellCheck={false}
                            placeholder="music_lover"
                            onChange={(event) => {
                                setUsername(event.target.value);
                                setFormError(null);
                            }}
                        />
                    </label>

                    <label className="field">
                        <span className="field-label">Пароль</span>
                        <input
                            className="field-input"
                            type="password"
                            value={password}
                            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                            placeholder={mode === 'register' ? 'Не короче 8 символов' : '••••••••'}
                            onChange={(event) => {
                                setPassword(event.target.value);
                                setFormError(null);
                            }}
                        />
                    </label>

                    {mode === 'register' ? (
                        <label className="field">
                            <span className="field-label">Повторите пароль</span>
                            <input
                                className="field-input"
                                type="password"
                                value={confirm}
                                autoComplete="new-password"
                                placeholder="Ещё раз"
                                onChange={(event) => {
                                    setConfirm(event.target.value);
                                    setFormError(null);
                                }}
                            />
                        </label>
                    ) : null}

                    {formError || error ? (
                        <div className="form-error" role="alert">
                            <Icon name="close" size={15} />
                            <span>{formError ?? error}</span>
                        </div>
                    ) : null}

                    <button type="submit" className="button button-accent auth-submit" disabled={busy}>
                        {busy ? <span className="button-spinner" /> : null}
                        {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
                    </button>
                </form>

                <div className="auth-features">
                    {FEATURES.map((feature) => (
                        <div className="auth-feature" key={feature.title}>
                            <span className="auth-feature-icon">
                                <Icon name={feature.icon} size={17} />
                            </span>
                            <div>
                                <strong>{feature.title}</strong>
                                <span>{feature.text}</span>
                            </div>
                        </div>
                    ))}
                </div>

                <p className="auth-footnote">
                    Пароль хранится в виде необратимого хеша, сессия — только на этом устройстве.
                </p>
            </section>
        </div>
    );
}
