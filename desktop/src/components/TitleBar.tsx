import { useEffect, useState } from 'react';
import { Icon } from './Icon';

interface TitleBarProps {
    title: string;
}

export function TitleBar({ title }: TitleBarProps) {
    const [maximized, setMaximized] = useState(false);
    const bridge = window.lumen;

    useEffect(() => {
        if (!bridge) return undefined;
        return bridge.window.onMaximized(setMaximized);
    }, [bridge]);

    return (
        <header className="titlebar">
            <div className="titlebar-left">
                <span className="titlebar-mark" />
                <span className="titlebar-title">{title}</span>
            </div>
            <div className="titlebar-drag" />
            {bridge ? (
                <div className="window-controls">
                    <button
                        type="button"
                        className="window-button"
                        title="Свернуть"
                        aria-label="Свернуть"
                        onClick={() => bridge.window.minimize()}
                    >
                        <Icon name="minimize" size={16} />
                    </button>
                    <button
                        type="button"
                        className="window-button"
                        title={maximized ? 'Восстановить' : 'Развернуть'}
                        aria-label={maximized ? 'Восстановить' : 'Развернуть'}
                        onClick={() => bridge.window.toggleMaximize()}
                    >
                        <Icon name={maximized ? 'restore' : 'maximize'} size={14} />
                    </button>
                    <button
                        type="button"
                        className="window-button window-button-close"
                        title="Закрыть"
                        aria-label="Закрыть"
                        onClick={() => bridge.window.close()}
                    >
                        <Icon name="close" size={16} />
                    </button>
                </div>
            ) : null}
        </header>
    );
}
