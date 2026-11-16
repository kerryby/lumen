import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { User } from '../../shared/types';
import { SESSION_COOKIE } from '../../shared/config';
import {
    cleanupSessions,
    clearLoginFailures,
    clearSessionCookie,
    createSession,
    destroySession,
    findSessionUser,
    loginRateKey,
    loginRetryAfter,
    recordLoginFailure,
    rowToUser,
    setSessionCookie,
} from '../auth';
import type { UserRow } from '../db';
import { loginSchema, registerSchema } from '../schemas';
import { hashPassword, verifyPassword } from '../security';

function firstIssue(error: { issues: Array<{ message: string }> }): string {
    return error.issues[0]?.message ?? 'Некорректные данные';
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
    app.post('/register', async (request, reply) => {
        const parsed = registerSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: firstIssue(parsed.error) });
        }
        const { username, password, displayName } = parsed.data;
        const db = request.database;
        const existing = db.get<{ id: string }>('SELECT id FROM users WHERE username = ?', username);
        if (existing) {
            return reply.code(409).send({ error: 'Такой логин уже занят' });
        }
        const id = randomUUID();
        const passwordHash = await hashPassword(password);
        try {
            db.run(
                'INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
                id,
                username,
                displayName?.trim() || username,
                passwordHash,
                Date.now(),
            );
        } catch (error) {
            request.log.error(error, 'не удалось создать пользователя');
            return reply.code(409).send({ error: 'Не удалось создать аккаунт' });
        }

        cleanupSessions(db);
        const token = createSession(db, id);
        setSessionCookie(reply, token);
        const user: User = {
            id,
            username,
            displayName: displayName?.trim() || username,
            createdAt: Date.now(),
        };
        return reply.code(201).send({ user });
    });

    app.post('/login', async (request, reply) => {
        const parsed = loginSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: firstIssue(parsed.error) });
        }
        const { username, password } = parsed.data;
        const key = loginRateKey(username, request.ip);
        const retryAfter = loginRetryAfter(key);
        if (retryAfter > 0) {
            reply.header('Retry-After', String(retryAfter));
            return reply.code(429).send({ error: `Слишком много попыток. Повторите через ${retryAfter} с.` });
        }

        const row = request.database.get<UserRow>(
            'SELECT * FROM users WHERE username = ?',
            username,
        );
        if (!row || !(await verifyPassword(password, row.password_hash))) {
            recordLoginFailure(key);
            return reply.code(401).send({ error: 'Неверный логин или пароль' });
        }

        clearLoginFailures(key);
        cleanupSessions(request.database);
        const token = createSession(request.database, row.id);
        setSessionCookie(reply, token);
        return reply.send({ user: rowToUser(row) });
    });

    app.post('/logout', async (request, reply) => {
        const token = request.cookies[SESSION_COOKIE];
        if (token) {
            destroySession(request.database, token);
        }
        clearSessionCookie(reply);
        return reply.send({ ok: true });
    });

    app.get('/me', async (request, reply) => {
        const token = request.cookies[SESSION_COOKIE];
        if (!token) {
            return reply.code(401).send({ error: 'Требуется вход в аккаунт' });
        }
        const user = findSessionUser(request.database, token);
        if (!user) {
            clearSessionCookie(reply);
            return reply.code(401).send({ error: 'Сессия истекла' });
        }
        return reply.send({ user });
    });
}
