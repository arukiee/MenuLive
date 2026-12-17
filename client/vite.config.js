import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Use the same project-root .env as the Express server.
export default defineConfig({ envDir: fileURLToPath(new URL('../', import.meta.url)) });
