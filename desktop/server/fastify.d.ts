import type { Database } from './db';
import type { SecretBox } from './security';
import type { User } from '../shared/types';

declare module 'fastify' {
    interface FastifyRequest {
        database: Database;
        secretBox: SecretBox;
        user: User;
    }
}
