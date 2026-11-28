import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
    scrypt,
    timingSafeEqual,
} from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }, (error, key) => {
            if (error) {
                reject(error);
                return;
            }
            resolve(key);
        });
    });
}

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await deriveKey(password, salt);
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
        return false;
    }
    const salt = Buffer.from(parts[4] ?? '', 'hex');
    const expected = Buffer.from(parts[5] ?? '', 'hex');
    if (salt.length === 0 || expected.length === 0) {
        return false;
    }
    const actual = await deriveKey(password, salt);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function sha256Hex(value: string): string {
    return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
}

export class SecretBox {
    private readonly key: Buffer;

    constructor(dataDir: string) {
        mkdirSync(dataDir, { recursive: true });
        const keyPath = path.join(dataDir, 'secret.key');
        if (existsSync(keyPath)) {
            const key = readFileSync(keyPath);
            if (key.length !== 32) {
                throw new Error(`Файл ключа повреждён: ${keyPath}`);
            }
            this.key = key;
            return;
        }
        const key = randomBytes(32);
        writeFileSync(keyPath, key, { mode: 0o600 });
        if (process.platform !== 'win32') {
            // На Windows права POSIX не применяются: файл защищён ACL профиля.
            chmodSync(keyPath, 0o600);
        }
        this.key = key;
    }

    encrypt(value: unknown): string {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.key, iv);
        const plain = Buffer.from(JSON.stringify(value), 'utf8');
        const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
        const tag = cipher.getAuthTag();
        return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
    }

    decrypt<T>(payload: string): T {
        const parts = payload.split('.');
        if (parts.length !== 4 || parts[0] !== 'v1') {
            throw new Error('Неизвестный формат зашифрованных данных');
        }
        const iv = Buffer.from(parts[1] ?? '', 'base64url');
        const tag = Buffer.from(parts[2] ?? '', 'base64url');
        const data = Buffer.from(parts[3] ?? '', 'base64url');
        const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
        return JSON.parse(decrypted.toString('utf8')) as T;
    }
}
