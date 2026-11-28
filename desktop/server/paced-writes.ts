import type { Server, Socket } from 'node:net';
import { setImmediate as nextTurn } from 'node:timers/promises';

/*
 * На этой машине loopback теряет крупные TCP-сегменты: ответы больше ~16 КБ
 * зависают, если записать их одним куском. Запись блоками по 8 КБ с передачей
 * управления event loop проходит стабильно (~15 МБ/с), чего с запасом хватает
 * для локальных ассетов и аудиопотока.
 */
const MAX_CHUNK = 8 * 1024;
const QUEUE_LIMIT = 1024 * 1024;
const QUEUE_RESUME = QUEUE_LIMIT / 2;

interface QueueItem {
    chunk: Buffer;
    callback?: (error?: Error | null) => void;
}

function waitForDrain(socket: Socket): Promise<void> {
    return new Promise((resolve) => {
        const cleanup = (): void => {
            socket.off('drain', onDrain);
            socket.off('close', onClose);
        };
        const onDrain = (): void => {
            cleanup();
            resolve();
        };
        const onClose = (): void => {
            cleanup();
            resolve();
        };
        socket.once('drain', onDrain);
        socket.once('close', onClose);
    });
}

function asBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
    if (Buffer.isBuffer(chunk)) {
        return chunk;
    }
    if (chunk instanceof Uint8Array) {
        return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    }
    return Buffer.from(String(chunk), encoding);
}

function paceSocket(socket: Socket): void {
    const originalWrite = socket.write.bind(socket);
    const originalEnd = socket.end.bind(socket);

    const queue: QueueItem[] = [];
    let queuedBytes = 0;
    let flushing = false;
    let ending = false;
    let endCalled = false;
    let wantsDrain = false;
    let endCallback: ((error?: Error | null) => void) | undefined;

    // Отключаем склейку записей: она собирает несколько ответов в один крупный
    // сегмент и снова упирается в ограничение loopback.
    socket.cork = (): void => undefined;
    socket.uncork = (): void => undefined;

    const releaseDrain = (): void => {
        if (wantsDrain && queuedBytes <= QUEUE_RESUME) {
            wantsDrain = false;
            socket.emit('drain');
        }
    };

    const finish = (): void => {
        if (!ending || endCalled || queue.length > 0) {
            return;
        }
        endCalled = true;
        if (endCallback) {
            originalEnd(endCallback);
        } else {
            originalEnd();
        }
    };

    const flush = async (): Promise<void> => {
        if (flushing) {
            return;
        }
        flushing = true;
        try {
            while (queue.length > 0) {
                const item = queue.shift();
                if (!item) {
                    break;
                }
                queuedBytes -= item.chunk.length;
                for (let offset = 0; offset < item.chunk.length; offset += MAX_CHUNK) {
                    const part = item.chunk.subarray(
                        offset,
                        Math.min(offset + MAX_CHUNK, item.chunk.length),
                    );
                    if (!originalWrite(part)) {
                        await waitForDrain(socket);
                    }
                    // Даём ядру доставить сегмент, прежде чем писать следующий.
                    await nextTurn();
                }
                item.callback?.();
                releaseDrain();
            }
        } catch (error) {
            for (const item of queue.splice(0)) {
                item.callback?.(error instanceof Error ? error : new Error(String(error)));
            }
            queuedBytes = 0;
        } finally {
            flushing = false;
        }
        finish();
    };

    socket.write = ((chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
        if (typeof encoding === 'function') {
            callback = encoding;
            encoding = undefined;
        }
        const buffer = asBuffer(chunk, encoding as BufferEncoding | undefined);
        if (buffer.length === 0) {
            (callback as QueueItem['callback'])?.(null);
            return true;
        }
        queue.push({ chunk: buffer, callback: callback as QueueItem['callback'] });
        queuedBytes += buffer.length;
        void flush();
        if (queuedBytes >= QUEUE_LIMIT) {
            wantsDrain = true;
            return false;
        }
        return true;
    }) as Socket['write'];

    socket.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown): Socket => {
        if (typeof chunk === 'function') {
            callback = chunk;
            chunk = undefined;
            encoding = undefined;
        } else if (typeof encoding === 'function') {
            callback = encoding;
            encoding = undefined;
        }
        if (ending) {
            return socket;
        }
        if (chunk !== undefined && chunk !== null) {
            socket.write(
                chunk as string | Uint8Array,
                encoding as BufferEncoding | undefined,
            );
        }
        ending = true;
        endCallback = callback as ((error?: Error | null) => void) | undefined;
        void flush();
        return socket;
    }) as Socket['end'];

    socket.once('close', () => {
        for (const item of queue.splice(0)) {
            item.callback?.(new Error('Соединение закрыто'));
        }
        queuedBytes = 0;
    });
}

export function pacedWritesEnabled(): boolean {
    // Патч нужен только из-за особенности loopback на Linux-машине разработчика.
    // На Windows/macOS он лишний и только замедляет локальные ответы.
    return process.platform === 'linux' || process.env.LUMEN_PACED_WRITES === '1';
}

export function enablePacedWrites(server: Server): void {
    if (!pacedWritesEnabled()) {
        return;
    }
    server.on('connection', (socket) => paceSocket(socket));
}
