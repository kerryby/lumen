import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { enablePacedWrites } from './server/paced-writes.ts';
import { API_PORT } from './shared/config.ts';

// Dev-сервер отдаёт модули через тот же loopback, что и Fastify.
const pacedLoopback: Plugin = {
    name: 'lumen-paced-loopback',
    configureServer(server) {
        if (server.httpServer) {
            enablePacedWrites(server.httpServer);
        }
    },
};

export default defineConfig({
    plugins: [react(), pacedLoopback],
    server: {
        host: '127.0.0.1',
        port: 5173,
        strictPort: true,
        proxy: {
            '/api': {
                target: `http://127.0.0.1:${API_PORT}`,
                changeOrigin: false,
            },
        },
    },
    build: {
        outDir: 'dist',
        sourcemap: true,
    },
});
