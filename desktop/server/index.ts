import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { User } from '../shared/types';
import { requireUser } from './auth';
import { Database } from './db';
import { detectYtDlp } from './providers';
import { authRoutes } from './routes/auth';
import { libraryRoutes } from './routes/library';
import { mediaRoutes } from './routes/media';
import { musicRoutes } from './routes/music';
import { settingsRoutes } from './routes/settings';
import { enablePacedWrites } from './paced-writes';
import { SecretBox } from './security';
import { configureTools } from './tools';

export interface ServerOptions {
    dataDir: string;
    staticDir: string;
    version: string;
    /** Каталоги, где искать yt-dlp/ffmpeg раньше системного PATH. */
    toolDirs?: string[];
}

export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
    configureTools({ dirs: options.toolDirs });
    // Первый запуск yt-dlp на Windows может занять несколько секунд
    // (распаковка exe и проверка антивирусом). Прогреваем заранее,
    // чтобы первый поиск не ждал проверки утилиты.
    void detectYtDlp();
    const database = new Database(options.dataDir);
    const secretBox = new SecretBox(options.dataDir);

    const app = Fastify({
        logger: { level: 'warn' },
        bodyLimit: 2 * 1024 * 1024,
        disableRequestLogging: true,
        exposeHeadRoutes: false,
        trustProxy: false,
    });

    enablePacedWrites(app.server);

    await app.register(cookie);

    app.decorateRequest('database', null as unknown as Database);
    app.decorateRequest('secretBox', null as unknown as SecretBox);
    app.decorateRequest('user', null as unknown as User);

    app.addHook('onRequest', async (request) => {
        request.database = database;
        request.secretBox = secretBox;
    });

    await app.register(authRoutes, { prefix: '/api/auth' });

    await app.register(
        async (api) => {
            api.addHook('preHandler', requireUser);
            await api.register(settingsRoutes);
            await api.register(libraryRoutes);
            await api.register(musicRoutes);
        },
        { prefix: '/api' },
    );

    await app.register(mediaRoutes, { prefix: '/api' });

    app.get('/api/health', async () => ({ ok: true, version: options.version }));

    const indexPath = path.join(options.staticDir, 'index.html');
    if (existsSync(indexPath)) {
        await app.register(fastifyStatic, {
            root: options.staticDir,
            prefix: '/',
            index: ['index.html'],
        });
    }

    app.setNotFoundHandler((request, reply) => {
        if (request.url.startsWith('/api/')) {
            return reply.code(404).send({ error: 'Метод API не найден' });
        }
        return reply.code(404).send({ error: 'Страница не найдена' });
    });

    app.setErrorHandler((error, request, reply) => {
        const statusCandidate = (error as { statusCode?: unknown }).statusCode;
        const status =
            typeof statusCandidate === 'number' && statusCandidate >= 400
                ? statusCandidate
                : 500;
        if (status >= 500) {
            request.log.error(error);
        }
        if (reply.sent) {
            return;
        }
        const message = error instanceof Error ? error.message : String(error);
        return reply.code(status).send({
            error: status >= 500 ? 'Внутренняя ошибка сервера' : message,
        });
    });

    app.addHook('onClose', async () => {
        database.close();
    });

    return app;
}
