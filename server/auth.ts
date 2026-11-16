import type { FastifyReply, FastifyRequest } from 'fastify';
import type { User } from '../shared/types';
import { SESSION_COOKIE } from '../shared/config';
import type { Database, UserRow } from './db';
import { randomToken, sha256Hex } from './security';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

interface AttemptRecord {
    count: number;
    resetAt: number;
}

const loginAttempts = new Map<string, AttemptRecord>();

export function rowToUser(row: UserRow): User {
    return {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        createdAt: row.created_at,
    };
}

export function cleanupSessions(db: Database): void {
    db.run('DELETE FROM sessions WHERE expires_at <= ?', Date.now());
}

export function createSession(db: Database, userId: string): string {
    const token = randomToken(32);
    const now = Date.now();
    db.run(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        sha256Hex(token),
        userId,
        now,
        now + SESSION_TTL_MS,
    );
    return token;
}

export function destroySession(db: Database, token: string): void {
    db.run('DELETE FROM sessions WHERE token_hash = ?', sha256Hex(token));
}

export function findSessionUser(db: Database, token: string): User | null {
    const row = db.get<UserRow>(
        `SELECT u.* FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
        sha256Hex(token),
        Date.now(),
    );
    return row ? rowToUser(row) : null;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
    reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
}

export function clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function loginRateKey(username: string, ip: string): string {
    return `${username.trim().toLowerCase()}:${ip}`;
}

export function loginRetryAfter(key: string): number {
    const record = loginAttempts.get(key);
    if (!record) {
        return 0;
    }
    if (record.resetAt <= Date.now()) {
        loginAttempts.delete(key);
        return 0;
    }
    if (record.count < LOGIN_MAX_ATTEMPTS) {
        return 0;
    }
    return Math.ceil((record.resetAt - Date.now()) / 1000);
}

export function recordLoginFailure(key: string): void {
    const now = Date.now();
    const record = loginAttempts.get(key);
    if (!record || record.resetAt <= now) {
        loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
        return;
    }
    record.count += 1;
}

export function clearLoginFailures(key: string): void {
    loginAttempts.delete(key);
}

export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) {
        await reply.code(401).send({ error: 'Требуется вход в аккаунт' });
        return;
    }
    const user = findSessionUser(request.database, token);
    if (!user) {
        clearSessionCookie(reply);
        await reply.code(401).send({ error: 'Сессия истекла, войдите заново' });
        return;
    }
    request.user = user;
}
