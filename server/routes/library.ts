import type { FastifyInstance } from 'fastify';
import type { Track } from '../../shared/types';
import type { HistoryRow, LibraryRow } from '../db';
import { historySchema, trackSchema } from '../schemas';
import { normalizeTrack, parseTrackRows } from '../track-utils';

export async function libraryRoutes(app: FastifyInstance): Promise<void> {
    app.get('/library', async (request, reply) => {
        const rows = request.database.all<LibraryRow>(
            'SELECT * FROM library WHERE user_id = ? ORDER BY added_at DESC',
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
        request.database.run(
            'DELETE FROM library WHERE user_id = ? AND track_key = ?',
            request.user.id,
            decodeURIComponent(key),
        );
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
