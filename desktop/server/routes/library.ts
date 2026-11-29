import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Track } from '../../shared/types';
import type { HistoryRow, LibraryRow } from '../db';
import { historySchema, trackSchema } from '../schemas';
import { normalizeTrack, parseTrackRows } from '../track-utils';

export async function libraryRoutes(app: FastifyInstance): Promise<void> {
    app.get('/library', async (request, reply) => {
        const rows = request.database.all<LibraryRow>(
            `SELECT library.* FROM library LEFT JOIN library_order AS ordering
             ON ordering.user_id = library.user_id AND ordering.track_key = library.track_key
             WHERE library.user_id = ? ORDER BY ordering.position ASC NULLS FIRST, library.added_at DESC`, 
            request.user.id,
        );
        return reply.send({ tracks: parseTrackRows(rows) });
    });

    app.post('/library', async (request, reply) => {
        const parsed = trackSchema.safeParse((request.body as { track?: unknown })?.track);
        if (!parsed.success) {
            return reply.code(400).send({ error: 'Некорректные данные трека' });
        }
        const track = normalizeTrack(parsed.data);
        request.database.run(
            `INSERT INTO library (user_id, track_key, data, added_at) VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, track_key) DO UPDATE SET data = excluded.data`,
            request.user.id,
            track.key,
            JSON.stringify(track),
            Date.now(),
        );
        return reply.code(201).send({ track });
    });

    app.delete('/library/:key', async (request, reply) => {
        const key = (request.params as { key?: string }).key ?? '';
        request.database.transaction(() => {
            request.database.run(
                'DELETE FROM library WHERE user_id = ? AND track_key = ?',
                request.user.id,
                key,
            );
            request.database.run('DELETE FROM library_order WHERE user_id = ? AND track_key = ?', request.user.id, key);
        });
        return reply.send({ ok: true });
    });

    app.put('/library/order', async (request, reply) => {
        const keys = (request.body as { keys?: unknown })?.keys;
        if (!Array.isArray(keys) || !keys.every((key) => typeof key === 'string') || new Set(keys).size !== keys.length) {
            return reply.code(400).send({ error: 'Некорректный порядок треков' });
        }
        const rows = request.database.all<{ track_key: string }>('SELECT track_key FROM library WHERE user_id = ?', request.user.id);
        const existing = new Set(rows.map((row) => row.track_key));
        if (keys.length !== existing.size || !keys.every((key) => existing.has(key))) {
            return reply.code(409).send({ error: 'Библиотека изменилась, обновите список' });
        }
        request.database.transaction(() => {
            request.database.run('DELETE FROM library_order WHERE user_id = ?', request.user.id);
            keys.forEach((key, index) => request.database.run('INSERT INTO library_order VALUES (?, ?, ?)', request.user.id, key, index));
        });
        return reply.send({ ok: true });
    });

    app.get('/playlists', async (request, reply) => {
        const rows = request.database.all<{ id: string; name: string }>('SELECT id, name FROM playlists WHERE user_id = ? ORDER BY created_at DESC', request.user.id);
        const playlists = rows.map((row) => ({ ...row, tracks: parseTrackRows(request.database.all<LibraryRow>('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY added_at ASC, rowid ASC', row.id)) }));
        return reply.send({ playlists });
    });

    app.post('/playlists', async (request, reply) => {
        const name = (request.body as { name?: unknown })?.name;
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return reply.code(400).send({ error: 'Введите название плейлиста' });
        const playlist = { id: randomUUID(), name: name.trim(), tracks: [] };
        request.database.run('INSERT INTO playlists VALUES (?, ?, ?, ?)', playlist.id, request.user.id, playlist.name, Date.now());
        return reply.code(201).send({ playlist });
    });

    app.delete('/playlists/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        request.database.run('DELETE FROM playlists WHERE id = ? AND user_id = ?', id, request.user.id);
        return reply.send({ ok: true });
    });

    app.post('/playlists/:id/tracks', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!request.database.get('SELECT id FROM playlists WHERE id = ? AND user_id = ?', id, request.user.id)) return reply.code(404).send({ error: 'Плейлист не найден' });
        const parsed = trackSchema.safeParse((request.body as { track?: unknown })?.track);
        if (!parsed.success) return reply.code(400).send({ error: 'Некорректные данные трека' });
        const track = normalizeTrack(parsed.data);
        request.database.run('INSERT INTO playlist_tracks VALUES (?, ?, ?, ?) ON CONFLICT(playlist_id, track_key) DO UPDATE SET data = excluded.data', id, track.key, JSON.stringify(track), Date.now());
        return reply.code(201).send({ track });
    });

    app.put('/playlists/:id/tracks/order', async (request, reply) => {
        const { id } = request.params as { id: string };
        if (!request.database.get('SELECT id FROM playlists WHERE id = ? AND user_id = ?', id, request.user.id)) return reply.code(404).send({ error: 'Плейлист не найден' });
        const keys = (request.body as { keys?: unknown })?.keys;
        if (!Array.isArray(keys) || !keys.every((key) => typeof key === 'string') || new Set(keys).size !== keys.length) {
            return reply.code(400).send({ error: 'Некорректный порядок треков' });
        }
        const rows = request.database.all<{ track_key: string }>('SELECT track_key FROM playlist_tracks WHERE playlist_id = ?', id);
        const existing = new Set(rows.map((row) => row.track_key));
        if (keys.length !== existing.size || !keys.every((key) => existing.has(key))) {
            return reply.code(409).send({ error: 'Плейлист изменился, обновите список' });
        }
        request.database.transaction(() => {
            keys.forEach((key, index) => request.database.run('UPDATE playlist_tracks SET added_at = ? WHERE playlist_id = ? AND track_key = ?', index, id, key));
        });
        return reply.send({ ok: true });
    });

    app.delete('/playlists/:id/tracks/:key', async (request, reply) => {
        const { id, key } = request.params as { id: string; key: string };
        request.database.run('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_key = ? AND EXISTS (SELECT 1 FROM playlists WHERE id = ? AND user_id = ?)', id, key, id, request.user.id);
        return reply.send({ ok: true });
    });

    app.get('/history', async (request, reply) => {
        const limitRaw = (request.query as { limit?: string }).limit;
        const limit = Math.max(1, Math.min(Number(limitRaw) || 30, 100));
        const rows = request.database.all<HistoryRow>(
            'SELECT * FROM history WHERE user_id = ? ORDER BY played_at DESC LIMIT ?',
            request.user.id,
            limit * 3,
        );
        const seen = new Set<string>();
        const tracks: Track[] = [];
        for (const track of parseTrackRows(rows)) {
            if (seen.has(track.key)) {
                continue;
            }
            seen.add(track.key);
            tracks.push(track);
            if (tracks.length >= limit) {
                break;
            }
        }
        return reply.send({ tracks });
    });

    app.post('/history', async (request, reply) => {
        const parsed = historySchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: 'Некорректные данные трека' });
        }
        const track = normalizeTrack(parsed.data.track);
        request.database.run(
            'INSERT INTO history (user_id, track_key, data, played_at) VALUES (?, ?, ?, ?)',
            request.user.id,
            track.key,
            JSON.stringify(track),
            Date.now(),
        );
        request.database.run(
            `DELETE FROM history WHERE user_id = ? AND id NOT IN (
                SELECT id FROM history WHERE user_id = ? ORDER BY played_at DESC LIMIT 500
            )`,
            request.user.id,
            request.user.id,
        );
        return reply.code(201).send({ ok: true });
    });
}
