import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export interface UserRow {
    id: string;
    username: string;
    display_name: string;
    password_hash: string;
    created_at: number;
}

export interface SessionRow {
    token_hash: string;
    user_id: string;
    created_at: number;
    expires_at: number;
}

export interface LibraryRow {
    user_id: string;
    track_key: string;
    data: string;
    added_at: number;
}

export interface HistoryRow {
    id: number;
    user_id: string;
    track_key: string;
    data: string;
    played_at: number;
}

export interface SettingsRow {
    user_id: string;
    data: string;
    updated_at: number;
}

export interface CredentialsRow {
    user_id: string;
    data: string;
    updated_at: number;
}

type SqlParam = string | number | bigint | null | Uint8Array;

export class Database {
    private readonly db: DatabaseSync;

    constructor(dataDir: string) {
        mkdirSync(dataDir, { recursive: true });
        this.db = new DatabaseSync(path.join(dataDir, 'lumen.db'));
        this.db.exec('PRAGMA journal_mode = WAL');
        this.db.exec('PRAGMA foreign_keys = ON');
        this.db.exec('PRAGMA busy_timeout = 5000');
        this.migrate();
    }

    private migrate(): void {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                data TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS credentials (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                data TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS library (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                data TEXT NOT NULL,
                added_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, track_key)
            );

            CREATE TABLE IF NOT EXISTS library_order (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (user_id, track_key)
            );

            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                data TEXT NOT NULL,
                added_at INTEGER NOT NULL,
                PRIMARY KEY (playlist_id, track_key)
            );

            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                data TEXT NOT NULL,
                played_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_library_user_time ON library(user_id, added_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_user_time ON history(user_id, played_at DESC);
        `);
    }

    get<T>(sql: string, ...params: SqlParam[]): T | undefined {
        return this.db.prepare(sql).get(...params) as T | undefined;
    }

    all<T>(sql: string, ...params: SqlParam[]): T[] {
        return this.db.prepare(sql).all(...params) as T[];
    }

    run(sql: string, ...params: SqlParam[]): void {
        this.db.prepare(sql).run(...params);
    }

    transaction<T>(fn: () => T): T {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const result = fn();
            this.db.exec('COMMIT');
            return result;
        } catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }

    close(): void {
        this.db.close();
    }
}
