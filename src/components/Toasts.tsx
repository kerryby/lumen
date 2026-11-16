import { useSyncExternalStore } from 'react';
import { Icon, type IconName } from './Icon';

export type ToastTone = 'info' | 'success' | 'error';

interface Toast {
    id: number;
    message: string;
    tone: ToastTone;
}

const TOAST_LIFETIME_MS = 5200;
const TOAST_LIMIT = 4;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, number>();

function notify(): void {
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function snapshot(): Toast[] {
    return toasts;
}

function scheduleDismiss(id: number): void {
    const timer = window.setTimeout(() => dismissToast(id), TOAST_LIFETIME_MS);
    timers.set(id, timer);
}

export function dismissToast(id: number): void {
    const timer = timers.get(id);
    if (timer !== undefined) {
        window.clearTimeout(timer);
        timers.delete(id);
    }
    if (!toasts.some((toast) => toast.id === id)) {
        return;
    }
    toasts = toasts.filter((toast) => toast.id !== id);
    notify();
}

export function showToast(message: string, tone: ToastTone = 'info'): void {
    const toast: Toast = { id: nextId++, message, tone };
    toasts = [...toasts, toast].slice(-TOAST_LIMIT);
    notify();
    scheduleDismiss(toast.id);
}

const TONE_ICONS: Record<ToastTone, IconName> = {
    info: 'sparkles',
    success: 'check',
    error: 'close',
};

export function ToastViewport() {
    const items = useSyncExternalStore(subscribe, snapshot, snapshot);

    return (
        <div className="toasts" role="region" aria-label="Уведомления">
            {items.map((toast) => (
                <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
                    <span className="toast-icon">
                        <Icon name={TONE_ICONS[toast.tone]} size={16} />
                    </span>
                    <span className="toast-message">{toast.message}</span>
                    <button
                        type="button"
                        className="icon-button toast-close"
                        aria-label="Закрыть уведомление"
                        onClick={() => dismissToast(toast.id)}
                    >
                        <Icon name="close" size={14} />
                    </button>
                </div>
            ))}
        </div>
    );
}
