import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CredentialsStatus, ServicesStatus } from '../../shared/types';
import { detectYtDlp } from '../providers';
import { credentialsSchema, settingsSchema } from '../schemas';
import { getCredentials, getSettings, saveCredentials, saveSettings } from '../user-data';

const displayNameSchema = z.object({
    displayName: z.string().trim().min(1, 'Имя не может быть пустым').max(40, 'Имя слишком длинное'),
});

function credentialsStatus(
    credentials: ReturnType<typeof getCredentials>,
): CredentialsStatus {
    const clientId = credentials.spotifyClientId;
    return {
        soundcloudClientId: Boolean(credentials.soundcloudClientId),
        yandexToken: Boolean(credentials.yandexToken),
        vkToken: Boolean(credentials.vkToken),
        spotifyClientId: Boolean(credentials.spotifyClientId),
        spotifyClientSecret: Boolean(credentials.spotifyClientSecret),
        spotifyClientIdPreview: clientId
            ? `${clientId.slice(0, 6)}${clientId.length > 6 ? '…' : ''}`
            : undefined,
    };
}

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
    app.get('/settings', async (request, reply) => {
        return reply.send({ settings: getSettings(request.database, request.user.id) });
    });

    app.put('/settings', async (request, reply) => {
        const parsed = settingsSchema.partial().safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Неверные настройки' });
        }
        const merged = { ...getSettings(request.database, request.user.id), ...parsed.data };
        const validated = settingsSchema.safeParse(merged);
        if (!validated.success) {
            return reply.code(400).send({ error: 'Неверные настройки' });
        }
        saveSettings(request.database, request.user.id, validated.data);
        return reply.send({ settings: validated.data });
    });

    app.get('/services', async (request, reply) => {
        const credentials = getCredentials(request.database, request.secretBox, request.user.id);
        const ytDlp = await detectYtDlp();
        const status: ServicesStatus = {
            youtube: {
                configured: Boolean(ytDlp),
                version: ytDlp ?? undefined,
                detail: ytDlp ? `yt-dlp ${ytDlp}` : 'yt-dlp не найден в системе',
            },
            soundcloud: {
                configured: true,
                mode: credentials.soundcloudClientId ? 'manual' : 'auto',
                detail: credentials.soundcloudClientId
                    ? 'используется ваш Client ID'
                    : 'Client ID определяется автоматически',
            },
            spotify: {
                configured: Boolean(credentials.spotifyClientId && credentials.spotifyClientSecret),
                detail:
                    credentials.spotifyClientId && credentials.spotifyClientSecret
                        ? 'поиск в Spotify, полный звук через YouTube Music'
                        : 'нужны Client ID и Client Secret',
            },
            vk: {
                configured: Boolean(credentials.vkToken),
                detail: credentials.vkToken
                    ? 'поиск и полные треки VK'
                    : 'нужен токен VK с правом audio',
            },
            yandex: {
                configured: Boolean(credentials.yandexToken),
                mode: credentials.yandexToken ? 'full' : 'youtube',
                detail: credentials.yandexToken
                    ? 'полное качество'
                    : 'поиск в Яндексе, полный звук через YouTube Music',
            },
        };
        return reply.send({ status });
    });

    app.get('/credentials', async (request, reply) => {
        const credentials = getCredentials(request.database, request.secretBox, request.user.id);
        return reply.send({ status: credentialsStatus(credentials) });
    });

    app.put('/credentials', async (request, reply) => {
        const parsed = credentialsSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Неверные данные' });
        }
        const current = getCredentials(request.database, request.secretBox, request.user.id);
        const next = { ...current };
        const keys = [
            'soundcloudClientId',
            'yandexToken',
            'vkToken',
            'spotifyClientId',
            'spotifyClientSecret',
        ] as const;
        for (const key of keys) {
            const value = parsed.data[key];
            if (value === undefined) {
                continue;
            }
            if (value.trim().length === 0) {
                delete next[key];
            } else {
                next[key] = value.trim();
            }
        }
        saveCredentials(request.database, request.secretBox, request.user.id, next);
        return reply.send({ status: credentialsStatus(next) });
    });

    app.patch('/account', async (request, reply) => {
        const parsed = displayNameSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Неверное имя' });
        }
        request.database.run(
            'UPDATE users SET display_name = ? WHERE id = ?',
            parsed.data.displayName,
            request.user.id,
        );
        return reply.send({
            user: { ...request.user, displayName: parsed.data.displayName },
        });
    });
}
